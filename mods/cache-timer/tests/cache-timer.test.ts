import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { ModelForkResult, On, RenderElement } from 'claude-code'

const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

function bottom(on: On, empty = false) {
  const b = { forks: 0, toasts: [] as string[], fail: false, throws: false, hold: undefined as Promise<void> | undefined }
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('turn.step', async function* (_$, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('ui.status', () => ({ value: undefined }))
  // A hook beneath the mod in cache-timer's own row. One not naming the plugin gets a row of its own
  // instead, which shows whether or not the mod calls next.
  on('ui.render', { component: 'AbovePrompt', plugin: 'cache-timer' }, ($, e) =>
    (empty ? { type: 'engine', ref: 0 } : h($.ui.resolve(e).Text, {}, 'below')) as RenderElement)
  on('ui.toast', (_$, e) => { b.toasts.push(e.text); return { value: undefined } })
  on('model.fork', async (): Promise<{ value: ModelForkResult }> => {
    b.forks++
    await b.hold
    if (b.throws) throw new Error('down')
    return { value: b.fail ? { isAnswered: false, reason: 'api-error', status: 500, error: 'server_error', usage } : { isAnswered: true, text: 'ok', usage } }
  })
  return b
}

async function step($: Engine, agentId?: string) {
  const s = $.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1, agentId })
  for await (const _ of s);
}

const BAND = {
  plugin: 'cache-timer',
  surface: 'terminal',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

// The texts above the prompt, top to bottom: the mod's line, then 'below' from what sits beneath.
async function band($: Engine) {
  const ui = await $.ui.mount(BAND)
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
  await ui.unmount()
  return texts.join('|')
}

const start = ($: Engine) => $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true })

test('no row while warm; expired line above what is beneath, until the next request', async ($, on) => {
  const clock = mock.clock(on)
  const b = bottom(on)
  await start($)
  await clock.advance(600_000)
  expect(await band($)).toBe('below') // no request yet
  await step($)
  await clock.advance(299_000)
  expect(await band($)).toBe('below')
  await clock.advance(1000)
  expect(await band($)).toBe('cache expired|below')
  await step($, 'sub') // a subagent's request doesn't touch the main cache
  expect(await band($)).toBe('cache expired|below')
  await step($)
  expect(await band($)).toBe('below')
  expect(b.forks).toBe(0)
})

test('keepwarm: pings 1 min before, up to the cap; a request resets it', { options: { mode: 'keepwarm', maxKeepwarmPings: 2 } }, async ($, on) => {
  const clock = mock.clock(on)
  const b = bottom(on)
  await start($)
  await step($)
  await clock.advance(239_000)
  expect(b.forks).toBe(0)
  await clock.advance(1000)
  expect(b.forks).toBe(1)
  await clock.advance(240_000)
  expect(b.forks).toBe(2)
  await clock.advance(600_000)
  expect(b.forks).toBe(2)
  expect(await band($)).toBe('cache expired|below')
  await step($)
  await clock.advance(240_000)
  expect(b.forks).toBe(3)
})

for (const how of ['fail', 'throws'] as const) {
  test(`keepwarm: one attempt per window when the ping ${how}`, { options: { mode: 'keepwarm' } }, async ($, on) => {
    const clock = mock.clock(on)
    const b = bottom(on)
    b[how] = true
    await start($)
    await step($)
    await clock.advance(299_000)
    expect(await band($)).toBe('below')
    await clock.advance(1000) // the failed ping didn't restart the TTL
    expect(await band($)).toBe('cache expired|below')
    await clock.advance(600_000)
    expect(b.forks).toBe(1)
    expect(b.toasts.length).toBe(1)
    expect(b.toasts[0]).toMatch(/^keepwarm failed/)
    await step($)
    await clock.advance(240_000)
    expect(b.forks).toBe(2)
  })
}

for (const fail of [false, true]) {
  test(`keepwarm: a request during a ${fail ? 'failing' : 'successful'} ping keeps its window`, { options: { mode: 'keepwarm', maxKeepwarmPings: 1 } }, async ($, on) => {
    const clock = mock.clock(on)
    const b = bottom(on)
    b.fail = fail
    let release = () => {}
    b.hold = new Promise<void>(r => { release = r })
    await start($)
    await step($)
    await clock.advance(240_000) // ping in flight
    await clock.advance(10_000)
    await step($) // new window at 250s
    await clock.advance(10_000)
    release()
    b.hold = undefined
    await clock.advance(230_000) // 240s into the new window: it may still ping
    expect(b.forks).toBe(2)
  })
}

test('old auto-handoff mode acts as default', { options: { mode: 'auto-handoff' } }, async ($, on) => {
  const clock = mock.clock(on)
  const b = bottom(on)
  await start($)
  await step($)
  await clock.advance(900_000)
  expect(b.forks).toBe(0)
  expect(await band($)).toBe('cache expired|below')
})

test('expired with nothing beneath: just the line', async ($, on) => {
  const clock = mock.clock(on)
  bottom(on, true) // what next(e) answers when no plugin draws beneath
  await start($)
  await step($)
  await clock.advance(300_000)
  expect(await band($)).toBe('cache expired')
})
