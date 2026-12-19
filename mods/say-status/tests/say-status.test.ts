import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { RenderElement } from 'claude-code'

import { clean, sayArgv } from '../hooks/speak'

const OK = { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
const USAGE = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
const DONE = { answer: 'Fixed src/login.ts and ran **npm test**', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as const

test('the filter keeps letters, digits, spaces and . , ? ! only', () => {
  expect(clean('Fixed the login redirect, tests pass!')).toBe('Fixed the login redirect, tests pass!')
  expect(clean('see ~/src/app.ts: **bold** `code` <b>x</b> https://x.io/a?b=1#c')).toBe('see src app.ts bold code b x b https x.io a?b 1 c')
  expect(clean("don't stop; it's 100% done")).toBe('dont stop its 100 done')
  expect(clean('émile — naïve 日本')).toBe('émile naïve 日本')
  expect(clean('  \n a \t b  ')).toBe('a b')
  expect(clean('###')).toBe('')
  expect(clean('x'.repeat(500))).toHaveLength(200)
})

test('say runs detached, with the voice only when it is a plain one', () => {
  expect(sayArgv('', 'hi').slice(3)).toEqual(['sh', 'say', '--', 'hi'])
  expect(sayArgv('Samantha', 'hi').slice(3)).toEqual(['sh', 'say', '-v', 'Samantha', '--', 'hi'])
  expect(sayArgv('-o x', 'hi').slice(3)).toEqual(['sh', 'say', '--', 'hi'])
  expect(sayArgv('', 'hi')[2]).toContain('&')
})

const run = ($: any, args: string) => $.command.run({ command: 'say-status', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } }) as Promise<{ text: string }>

// Boots the mod, then sends /say-status on unless isOn is false (a session starts off); resolves what ran and what Haiku was asked.
async function boot($: any, on: any, env: Record<string, string> = {}, reply = 'fixed the login redirect, tests pass', isOn = true) {
  const runs: string[][] = []
  const asked: { system: string; prompt: string }[] = []
  on('command.register', () => ({ value: { command: 'say-status' } }))
  const clock = mock.clock(on)
  mock.env(on, { HOME: '/home/me', ...env })
  on('process.run', (_: unknown, e: { argv: string[] }) => (runs.push(e.argv), { value: OK }))
  on('model.complete', (_: unknown, e: { system: string; prompt: string }) => (asked.push({ system: e.system, prompt: e.prompt }), { value: { isAnswered: true, text: reply, usage: USAGE } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('turn.complete', (_: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('classic.Notification', () => ({}))
  await $.session.start({ cwd: '/work/crierr-cc', surface: 'terminal', isInteractive: true })
  if (isOn) await run($, 'on')
  return { runs, asked, clock }
}
const said = (argv?: string[]) => argv?.slice(-1)[0]

test('turn end: Haiku is asked for plain words, the answer is filtered and said', async ($, on) => {
  const { runs, asked, clock } = await boot($, on, {}, '**Fixed** src/login.ts, tests pass!')
  await $.turn.complete(DONE)
  expect(asked).toHaveLength(0) // not on the hook's path
  await clock.advance(0)
  expect(asked[0]?.system).toContain('plain words only')
  expect(asked[0]?.prompt).toContain('npm test')
  expect(said(runs[0])).toBe('Fixed src login.ts, tests pass!')
})

test('a session starts off, so it is silent until told to speak', async ($, on) => {
  const { runs, asked, clock } = await boot($, on, {}, undefined, false)
  await $.turn.complete(DONE)
  await $.classic.Notification({ message: 'x', notification_type: 'permission_prompt' })
  await clock.advance(0)
  expect(asked).toHaveLength(0)
  expect(runs).toHaveLength(0)
})

test('a coord worker is off like any session, and a coordinator can turn it on', async ($, on) => {
  const { runs, asked, clock } = await boot($, on, { COORD_WORKER: '1' }, undefined, false)
  await $.turn.complete(DONE)
  await clock.advance(0)
  expect(runs).toHaveLength(0)
  expect((await run($, 'on')).text).toBe('say-status is on')
  await $.turn.complete(DONE)
  await clock.advance(0)
  expect(asked).toHaveLength(1)
  expect(runs).toHaveLength(1)
})

test('notification: a fixed phrase with the session name, no Haiku call', async ($, on) => {
  const { runs, asked, clock } = await boot($, on)
  await $.classic.Notification({ cwd: '/work/crierr-cc', message: 'Claude needs your permission', notification_type: 'permission_prompt' })
  await clock.advance(0)
  expect(asked).toHaveLength(0)
  expect(said(runs[0])).toBe('crierr cc needs you')
  await $.classic.Notification({ message: 'signed in', notification_type: 'auth_success' })
  await clock.advance(0)
  expect(runs).toHaveLength(1)
})

test('an interrupted turn, a subagent and an empty answer are not spoken', async ($, on) => {
  const { runs, clock } = await boot($, on)
  await $.turn.complete({ ...DONE, reason: 'aborted', isAborted: true })
  await $.turn.complete({ ...DONE, agentId: 'a1' })
  await $.turn.complete({ ...DONE, answer: '  ' })
  await clock.advance(0)
  expect(runs).toHaveLength(0)
})

test('a fresh session says off when asked bare, and on after /say-status on', async ($, on) => {
  await boot($, on, {}, undefined, false)
  expect((await run($, '')).text).toBe('say-status is off')
  await run($, 'on')
  expect((await run($, '')).text).toBe('say-status is on')
})

test('/say-status off silences both, on brings them back, anything else is usage', async ($, on) => {
  const { runs, clock } = await boot($, on)
  const say = (args: string) => run($, args)
  expect((await say('off')).text).toBe('say-status is off')
  await $.turn.complete(DONE)
  await $.classic.Notification({ message: 'x', notification_type: 'idle_prompt' })
  await clock.advance(0)
  expect(runs).toHaveLength(0)
  expect((await say('on')).text).toBe('say-status is on')
  await $.classic.Notification({ message: 'x', notification_type: 'idle_prompt' })
  await clock.advance(0)
  expect(runs).toHaveLength(1)
  expect((await say('voice Zarvox')).text).toContain('Usage')
})

test('the voice setting is passed as say -v', { options: { voice: 'Samantha' } }, async ($, on) => {
  const { runs, clock } = await boot($, on)
  await $.classic.Notification({ message: 'x', notification_type: 'permission_prompt' })
  await clock.advance(0)
  expect(runs[0]?.slice(5, 7)).toEqual(['-v', 'Samantha'])
})

const BAND = {
  plugin: 'say-status',
  surface: 'terminal',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

// The band's Text, in order, with a stand-in for the band below (cache-timer's): its own row, or nothing.
async function band($: Engine, props: object = {}) {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, ...props } })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text).join('')
  await ui.unmount()
  return texts
}
const below = (on: any, text: string | null) =>
  on('ui.render', ($: any, e: any) => { const { Box, Text } = $.ui.resolve(e); return (text === null ? h(Box, {}) : h(Box, {}, h(Text, {}, text))) as RenderElement })

test('the band: nothing of its own while off, a 🗣️ row while on, none under a survey', async ($, on) => {
  below(on, null)
  const toasts: string[] = []
  on('ui.toast', (_$: unknown, e: { text: string }) => (toasts.push(e.text), { value: undefined }))
  await boot($, on, {}, undefined, false)
  expect(await band($)).toBe('')
  await run($, 'on')
  expect(await band($)).toBe(' say on  ')
  expect(await band($, { hasSurvey: true })).toBe('')
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'say' })
  await ui.unmount()
  expect(toasts).toEqual(['say-status off'])
  expect(await band($)).toBe('')
  expect((await run($, '')).text).toBe('say-status is off')
})

test('the band shares the row of the band below it', async ($, on) => {
  below(on, '3 minutes ago')
  await boot($, on)
  expect(await band($)).toBe(' say on  3 minutes ago')
})
