import type { EngineInterface, Register } from 'claude-code'

import { SYSTEM, clean, sayArgv } from './speak'

// A Notification of these kinds means Claude is waiting on the person.
const WAITING = ['permission_prompt', 'idle_prompt', 'elicitation_dialog']

let voice = ''
let isWorker = false

async function isOn($: EngineInterface) {
  return !isWorker && (await $.store.get('enabled')) !== false
}

async function speak($: EngineInterface, text: string) {
  const said = clean(text)
  if (said) await $.process.run(sayArgv(voice, said))
}

async function summarize($: EngineInterface, answer: string) {
  const r = await $.model.complete({
    model: 'haiku',
    effort: 'low',
    system: SYSTEM,
    prompt: '<message>\n' + answer.slice(-4000) + '\n</message>',
    maxTokens: 100,
    timeoutMs: 30_000,
  })
  if (!r.isAnswered) return $.ui.log('say-status: no answer (' + r.reason + ')')
  await speak($, r.text)
}

export const register: Register = (on, options) => {
  voice = String(options.voice ?? '').trim()

  on('session.start', async ($, e, next) => {
    isWorker = Boolean(await $.env.get('COORD_WORKER'))
    await $.command.register({ name: 'say-status', description: 'Say status aloud: turn on / off', argumentHint: 'on|off' })
    return next(e)
  })

  on('command.run', { command: 'say-status' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg !== 'on' && arg !== 'off') return { text: 'Usage: /say-status on|off', isTextDisplayOnly: true }
    await $.store.set('enabled', arg === 'on')
    return { text: 'say-status is ' + arg, isTextDisplayOnly: true }
  })

  // The turn ended: a Haiku one-liner, made off this hook's path so the turn never waits for it.
  on('turn.complete', async ($, e, next) => {
    try {
      const answer = e.answer
      if (e.reason === 'answer' && !e.agentId && answer.trim() && (await isOn($))) {
        $.clock.after(0, () => void summarize($, answer).catch(err => $.ui.log('say-status: ' + err)))
      }
    } catch {
      // speaking must never stand in the turn's way
    }
    return next(e)
  })

  // Waiting for permission or input: a fixed phrase, no model call.
  on('classic.Notification', async ($, e, next) => {
    try {
      if (WAITING.includes(e.notification_type) && (await isOn($))) {
        const name = e.cwd.split('/').filter(Boolean).pop() ?? 'Claude'
        $.clock.after(0, () => void speak($, name + ' needs you').catch(err => $.ui.log('say-status: ' + err)))
      }
    } catch {
      // as above
    }
    return next(e)
  })
}
