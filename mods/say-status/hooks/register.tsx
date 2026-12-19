import type { EngineInterface, Register } from 'claude-code'

import { SYSTEM, clean, sayArgv } from './speak'

// A Notification of these kinds means Claude is waiting on the person.
const WAITING = ['permission_prompt', 'idle_prompt', 'elicitation_dialog']

async function speak($: EngineInterface, voice: string, text: string) {
  const said = clean(text)
  if (said) await $.process.run(sayArgv(voice, said))
}

async function summarize($: EngineInterface, voice: string, answer: string) {
  const r = await $.model.complete({
    model: 'haiku',
    effort: 'low',
    system: SYSTEM,
    prompt: '<message>\n' + answer.slice(-4000) + '\n</message>',
    maxTokens: 100,
    timeoutMs: 30_000,
  })
  if (!r.isAnswered) return $.ui.log('say-status: no answer (' + r.reason + ')')
  await speak($, voice, r.text)
}

export const register: Register = (on, options) => {
  const voice = String(options.voice ?? '').trim()
  // Per session and off at the start: nothing is stored, so a new session never inherits another's choice.
  let isOn = false

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'say-status', description: 'Say status aloud: show, or turn on / off', argumentHint: '[on|off]' })
    return next(e)
  })

  on('command.run', { command: 'say-status' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (!arg) return { text: 'say-status is ' + (isOn ? 'on' : 'off'), isTextDisplayOnly: true }
    if (arg !== 'on' && arg !== 'off') return { text: 'Usage: /say-status [on|off]', isTextDisplayOnly: true }
    isOn = arg === 'on'
    return { text: 'say-status is ' + arg, isTextDisplayOnly: true }
  })

  // The turn ended: a Haiku one-liner, made off this hook's path so the turn never waits for it.
  on('turn.complete', async ($, e, next) => {
    try {
      const answer = e.answer
      if (e.reason === 'answer' && !e.agentId && answer.trim() && isOn) {
        $.clock.after(0, () => void summarize($, voice, answer).catch(err => $.ui.log('say-status: ' + err)))
      }
    } catch {
      // speaking must never stand in the turn's way
    }
    return next(e)
  })

  // Waiting for permission or input: a fixed phrase, no model call.
  on('classic.Notification', async ($, e, next) => {
    try {
      if (WAITING.includes(e.notification_type) && isOn) {
        const name = e.cwd.split('/').filter(Boolean).pop() ?? 'Claude'
        $.clock.after(0, () => void speak($, voice, name + ' needs you').catch(err => $.ui.log('say-status: ' + err)))
      }
    } catch {
      // as above
    }
    return next(e)
  })
}
