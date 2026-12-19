import { atom, read, update } from 'claude-code'
import type { EngineInterface, Hook, Register } from 'claude-code'

import { SYSTEM, clean, parseReply, parseVoices, pickVoice, sayArgv } from './speak'
import type { Voice } from './speak'

// In $.state, so the band redraws when it changes. Off at the start and nothing is stored on disk; /clear keeps it (session.load).
const speaking = atom({ plugin: 'say-status', key: 'speaking' } as const, false)

async function setSpeaking($: EngineInterface, isOn: boolean) {
  await update($, speaking, () => isOn)
}

// /clear empties $.state and raises no session.start (nor classic.SessionStart, in a session), only this swap:
// a new session, no id and no rows kept. Read the value before the swap, write it back once the new one is bound.
export const keepOnClear: Hook<'session.load'> = async ($, e, next) => {
  const isClear = !e.id && !e.messages?.length
  const wasOn = isClear && (await read($, speaking))
  const r = await next(e)
  if (isClear && !r.skip) await setSpeaking($, wasOn)
  return r
}

// A Notification of these kinds means Claude is waiting on the person.
const WAITING = ['permission_prompt', 'idle_prompt', 'elicitation_dialog']

async function speak($: EngineInterface, voice: string, text: string) {
  const said = clean(text)
  if (said) await $.process.run(sayArgv(voice, said))
}

async function summarize($: EngineInterface, voice: string, defaultLanguage: string, listVoices: () => Promise<Voice[]>, answer: string) {
  const r = await $.model.complete({
    model: 'haiku',
    effort: 'low',
    system: SYSTEM,
    prompt: '<message>\n' + answer.slice(-4000) + '\n</message>',
    maxTokens: 200,
    timeoutMs: 30_000,
  })
  if (!r.isAnswered) return $.ui.log('say-status: no answer (' + r.reason + ')')
  const { locale, sentence } = parseReply(r.text)
  await speak($, pickVoice(locale ? await listVoices() : [], locale, voice, defaultLanguage), sentence)
}

export const register: Register = (on, options) => {
  const voice = String(options.voice ?? '').trim()
  const defaultLanguage = String(options.defaultLanguage ?? 'en').trim().toLowerCase()
  // `say -v ?`, once per session. A failed call is an empty list: the default voice.
  let voices: Promise<Voice[]> | undefined
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'say', description: 'Say status aloud: toggle, or turn on / off', argumentHint: '[on|off]' })
    return next(e)
  })

  // Bare toggles; on and off are idempotent, as a coordinator sends "/say on" blindly.
  on('command.run', { command: 'say' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg && arg !== 'on' && arg !== 'off') return { text: 'Usage: /say [on|off]', isTextDisplayOnly: true }
    const isOn = arg ? arg === 'on' : !(await read($, speaking))
    await setSpeaking($, isOn)
    return { text: 'say is ' + (isOn ? 'on' : 'off'), isTextDisplayOnly: true }
  })

  // The turn ended: a Haiku one-liner, made off this hook's path so the turn never waits for it.
  on('turn.complete', async ($, e, next) => {
    try {
      const answer = e.answer
      if (e.reason === 'answer' && !e.agentId && answer.trim() && (await read($, speaking))) {
        const listVoices = () =>
          (voices ??= $.process.run(['say', '-v', '?']).then(r => (r.exitCode === 0 ? parseVoices(r.stdout) : []), () => []))
        $.clock.after(0, () => void summarize($, voice, defaultLanguage, listVoices, answer).catch(err => $.ui.log('say-status: ' + err)))
      }
    } catch {
      // speaking must never stand in the turn's way
    }
    return next(e)
  })

  // Shown only while speaking is on. Each plugin's band is its own row, so the 🗣️ wraps the settled stack instead:
  // it sits at the start of the first row (cache-timer's, say) and the rows stay aligned beside it.
  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    if (e.props.hasSurvey || !(await read($, speaking))) return next(e)
    const { Box, Button } = $.ui.resolve(e)
    const rows = await next(e)
    return (
      <Box>
        <Button
          key="say"
          label="🗣️ "
          plain
          onPress={async () => {
            await setSpeaking($, false)
            $.ui.toast('say off', { timeoutMs: 4000 })
          }}
        />
        <Box flexDirection="column">{rows}</Box>
      </Box>
    )
  })

  on('session.load', keepOnClear)

  // Waiting for permission or input: a fixed phrase, no model call.
  on('classic.Notification', async ($, e, next) => {
    try {
      if (WAITING.includes(e.notification_type) && (await read($, speaking))) {
        const name = e.cwd.split('/').filter(Boolean).pop() ?? 'Claude'
        $.clock.after(0, () => void speak($, voice, name + ' needs you').catch(err => $.ui.log('say-status: ' + err)))
      }
    } catch {
      // as above
    }
    return next(e)
  })
}
