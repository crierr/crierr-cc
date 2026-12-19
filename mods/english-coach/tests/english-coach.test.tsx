import { expect, mock, test } from 'claude-code/testing'

import { changedWords } from '../hooks/diff'

const PANE = {
  plugin: 'english-coach',
  component: 'Pane',
  requestId: 'english-coach',
  props: { title: 'English coach', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

test('the diff marks the replaced and the new words', async () => {
  const before = changedWords('I has a apple', 'I have an apple')
  expect(before.filter(w => w.isChanged).map(w => w.text)).toEqual(['has', 'a'])
  const after = changedWords('I have an apple', 'I has a apple')
  expect(after.filter(w => w.isChanged).map(w => w.text)).toEqual(['have', 'an'])
})

test('a typed prompt with a mistake becomes a card, and dismiss removes it', async ($, on) => {
  const answer = { corrections: [{ before: 'I has a apple', after: 'I have an apple', type: 'grammar', why: 'agreement' }] }
  const asked: string[] = []
  on('command.register', () => ({ value: { command: 'english-coach' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.place', () => ({ value: { isPlaced: true, requestId: 'row' } }))
  on('ui.panes', () => ({ value: [] }))
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { HOME: '/home/me' })
  on('fs.read', () => ({ value: '- lowercase is fine' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('model.complete', (_, e) => {
    asked.push(String(e.system))
    return { value: { isAnswered: true, text: JSON.stringify(answer), usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'I has a apple', wait: false, origin: { kind: 'composer' } })
  await clock.advance(0)
  expect(asked[0]).toContain('lowercase is fine')

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /agreement/ }))?.text).toBe('agreement')
  expect((await ui.find({ type: 'Text', text: '− ' }))?.props.color).toBe('#dc2626') // diff gutter, not Before/Better
  expect((await ui.find({ type: 'Text', text: '+ ' }))?.props.color).toBe('#16a34a')
  expect(await ui.find({ type: 'Text', text: /Before|Better/ })).toBeUndefined()
  const x = await ui.find({ type: 'Button', text: '✕' })
  await ui.press({ key: x?.key ?? '' })
  expect(await ui.find({ type: 'Text', text: /agreement/ })).toBeUndefined()
  await ui.unmount()
})

test('the panel starts hidden; only bare /english-coach opens and closes it; a correction never pops it up but keeps cards', async ($, on) => {
  const answer = { corrections: [{ before: 'I has a apple', after: 'I have an apple', type: 'grammar', why: 'agreement' }] }
  let isUp = false
  const opens: string[] = []
  const closes: string[] = []
  on('command.register', () => ({ value: { command: 'english-coach' } }))
  on('ui.open', (_, e) => (opens.push(e.id), (isUp = true), { value: { isPlaced: true } }))
  on('ui.close', (_, e) => (closes.push(e.origin.kind), (isUp = false), { value: undefined }))
  on('ui.place', () => ({ value: { isPlaced: true, requestId: 'row' } }))
  on('ui.panes', () => ({ value: isUp ? [{ id: 'english-coach', title: 'English coach', isShown: true, isFocused: false, isPlaced: true }] : [] }))
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { HOME: '/home/me' })
  on('fs.read', () => ({ value: '' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('model.complete', () => ({ value: { isAnswered: true, text: JSON.stringify(answer), usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  const run = async (args: string) => (await $.command.run({ command: 'english-coach', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })) as { text: string }
  const typed = async () => {
    await $.prompt.submit({ text: 'I has a apple', wait: false, origin: { kind: 'composer' } })
    await clock.advance(0)
  }

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(opens).toEqual([]) // nothing opens it at session start
  await typed() // a correction: the panel stays closed
  expect(opens).toEqual([])
  expect((await run('')).text).toContain('panel shown') // hidden -> shown
  expect(opens).toHaveLength(1)
  expect((await run('')).text).toContain('panel hidden') // shown -> hidden
  expect(closes).toEqual(['plugin'])

  await typed() // a correction while closed: no pop-up
  expect(opens).toHaveLength(1)

  const reply = (await run('off')).text // on/off leaves the panel alone and says both states
  expect(reply).toContain('is off')
  expect(reply).toContain('panel hidden')
  await run('on')

  expect((await run('')).text).toContain('panel shown') // the card is there
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /agreement/ }))?.text).toBe('agreement')
  await ui.unmount()
  await typed() // a correction while it is open: still no new open
  expect(opens).toHaveLength(2)

  await run('') // hide again: the next correction stays quiet, a later open shows it
  await typed()
  expect(opens).toHaveLength(2)
  expect((await run('')).text).toContain('panel shown')
  expect(opens).toHaveLength(3)
})

const PLACED = (id: string) =>
  ({ plugin: 'english-coach', component: 'Placed', requestId: 'row', props: { id, plugin: 'english-coach' }, surface: 'terminal' }) as const

test('show in chat: the panel switch is remembered, and a correction is placed in the chat by default, and never opens the panel', async ($, on) => {
  const answer = { corrections: [{ before: 'I has a apple', after: 'I have an apple', type: 'grammar', why: 'agreement' }] }
  const placed: string[] = []
  const opens: string[] = []
  on('command.register', () => ({ value: { command: 'english-coach' } }))
  on('ui.open', (_, e) => (opens.push(e.id), { value: { isPlaced: true } }))
  on('ui.place', (_, e) => (placed.push(e.id), { value: { isPlaced: true, requestId: 'row' } }))
  on('ui.panes', () => ({ value: [] }))
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { HOME: '/home/me' })
  on('fs.read', () => ({ value: '' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('model.complete', () => ({ value: { isAnswered: true, text: JSON.stringify(answer), usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  const typed = async () => {
    await $.prompt.submit({ text: 'I has a apple', wait: false, origin: { kind: 'composer' } })
    await clock.advance(0)
  }
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  await typed() // on by default: one display-only row, drawn as the panel's card, and no panel
  expect(placed).toHaveLength(1)
  expect(opens).toEqual([])
  const row = await $.ui.mount(PLACED(placed[0] ?? ''))
  expect((await row.find({ type: 'Text', text: /agreement/ }))?.text).toBe('agreement')
  expect(await row.find({ type: 'Text', text: /grammar/ })).toBeDefined()
  expect((await row.find({ type: 'Text', text: '− ' }))?.props.color).toBe('#dc2626')
  expect((await row.find({ type: 'Text', text: '+ ' }))?.props.color).toBe('#16a34a')
  expect(await row.find({ type: 'Text', text: /Before|Better/ })).toBeUndefined()
  expect(await row.find({ type: 'Button', text: '✕' })).toBeUndefined() // no dismiss in the chat
  await row.unmount()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Button', key: 'in-chat' }))?.text).toBe('show in chat: on')
  await ui.press({ key: 'in-chat' }) // switch off: remembered
  expect((await ui.find({ type: 'Button', key: 'in-chat' }))?.text).toBe('show in chat: off')
  await ui.unmount()
  await typed()
  expect(placed).toHaveLength(1)
})

test('a session starts hidden: a stored hidden=false is ignored and a restored pane is closed', async ($, on) => {
  const answer = { corrections: [{ before: 'I has a apple', after: 'I have an apple', type: 'grammar', why: 'agreement' }] }
  let isUp = true // a resume brought the pane back open
  const opens: string[] = []
  const closes: string[] = []
  on('command.register', () => ({ value: { command: 'english-coach' } }))
  on('ui.open', (_, e) => (opens.push(e.id), (isUp = true), { value: { isPlaced: true } }))
  on('ui.close', (_, e) => (closes.push(e.origin.kind), (isUp = false), { value: undefined }))
  on('ui.place', () => ({ value: { isPlaced: true, requestId: 'row' } }))
  on('ui.panes', () => ({ value: isUp ? [{ id: 'english-coach', title: 'English coach', isShown: true, isFocused: false, isPlaced: true }] : [] }))
  const clock = mock.clock(on)
  mock.store(on, { hidden: false }) // left by an older version
  mock.env(on, { HOME: '/home/me' })
  on('fs.read', () => ({ value: '' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('model.complete', () => ({ value: { isAnswered: true, text: JSON.stringify(answer), usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(closes).toEqual(['plugin']) // the restored pane is closed at start
  await $.prompt.submit({ text: 'I has a apple', wait: false, origin: { kind: 'composer' } })
  await clock.advance(0)
  expect(opens).toEqual([])

  await $.command.run({ command: 'english-coach', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })
  expect(opens).toHaveLength(1)
})

// One typed prompt answered by Haiku with `answer`; the chat row it placed, mounted.
async function rowFor($: any, on: any, answer: unknown) {
  const placed: string[] = []
  on('command.register', () => ({ value: { command: 'english-coach' } }))
  on('ui.place', (_: unknown, e: { id: string }) => (placed.push(e.id), { value: { isPlaced: true, requestId: 'row' } }))
  on('ui.panes', () => ({ value: [] }))
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { HOME: '/home/me' })
  on('fs.read', () => ({ value: '' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('model.complete', () => ({ value: { isAnswered: true, text: JSON.stringify(answer), usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'I has a apple', wait: false, origin: { kind: 'composer' } })
  await clock.advance(0)
  return placed.length ? $.ui.mount(PLACED(placed[0] ?? '')) : undefined
}

const FIX = { before: 'I has a apple', after: 'I have an apple', type: 'grammar', why: 'agreement' }

test('a natural rewrite is drawn as a dim ≈ line after the why line', async ($, on) => {
  const row = await rowFor($, on, { corrections: [{ ...FIX, natural: 'I have an apple here' }] })
  const card = ((await row.drawn()) as any).children[0]
  const keys = card.children.map((c: any) => c.props.key)
  const flat = (n: any): string => (typeof n === 'string' ? n : (n.children ?? []).map(flat).join(''))
  expect(flat(card.children[4]).trim()).toBe('≈ I have an apple here')
  expect(keys).toEqual(['head', 'before', 'after', 'why', 'natural'])
  expect((await row.find({ type: 'Text', text: '≈ ' }))?.props.dimColor).toBe(true)
  expect((await row.find({ key: 'natural' }))?.text).toContain('I have an apple here')
  expect(await row.find({ type: 'Text', text: /agreement/ })).toBeDefined() // the why stays
  await row.unmount()
})

test('a rewrite that is the + line again is left out', async ($, on) => {
  const row = await rowFor($, on, { corrections: [{ ...FIX, natural: 'I have an apple.' }] }) // same words, punctuation aside
  expect(await row.find({ type: 'Text', text: '≈ ' })).toBeUndefined()
  expect(await row.find({ key: 'natural' })).toBeUndefined()
  expect(await row.find({ type: 'Text', text: '+ ' })).toBeDefined()
  await row.unmount()
})

test('an awkward but correct sentence makes a card with only the ≈ line and the why', async ($, on) => {
  const row = await rowFor($, on, { corrections: [{ before: 'I have an apple', natural: 'I have got an apple', type: 'naturalness', why: 'more usual' }] })
  expect(await row.find({ type: 'Text', text: '− ' })).toBeUndefined()
  expect(await row.find({ type: 'Text', text: '+ ' })).toBeUndefined()
  expect(await row.find({ type: 'Text', text: '≈ ' })).toBeDefined()
  expect(await row.find({ type: 'Text', text: /more usual/ })).toBeDefined()
  await row.unmount()
})

// The log.md entry a typed prompt appends, for a Haiku answer.
async function logFor($: any, on: any, answer: unknown) {
  const runs: string[][] = []
  on('command.register', () => ({ value: { command: 'english-coach' } }))
  on('ui.place', () => ({ value: { isPlaced: true, requestId: 'row' } }))
  on('ui.panes', () => ({ value: [] }))
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { HOME: '/home/me' })
  on('fs.read', () => ({ value: '' }))
  on('process.run', (_: unknown, e: { argv: string[] }) => (runs.push(e.argv), { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('model.complete', () => ({ value: { isAnswered: true, text: JSON.stringify(answer), usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'I has a apple', wait: false, origin: { kind: 'composer' } })
  await clock.advance(0)
  return runs[0]
}

test('log.md: a block per correction, labels aligned, Before struck through and After bold, appended', async ($, on) => {
  const argv = await logFor($, on, {
    corrections: [
      { ...FIX, natural: 'I have an apple here' },
      { before: 'I have an apple', natural: 'I have got an apple', type: 'naturalness', why: 'more usual' },
    ],
  })
  expect(argv?.[argv.length - 1]).toBe('/home/me/.local/state/english-coach/log.md')
  expect(argv?.[2]).toContain('>> "$2"') // append only
  expect(argv?.[2]).toContain('"## %s')
  expect(argv?.[4]).toBe(
    [
      '**grammar**',
      'Before:    I ~~has~~ ~~a~~ apple',
      'After:     I **have** **an** apple',
      'Why:       agreement',
      'Rephrased: I have an apple here',
      '',
      '**naturalness**',
      'Before:    I have an apple',
      'Why:       more usual',
      'Rephrased: I have got an apple',
      '',
      '',
    ].join('\n'),
  )
})

test('log.md: no Rephrased line without natural', async ($, on) => {
  const argv = await logFor($, on, { corrections: [FIX] })
  expect(argv?.[4]).toBe(['**grammar**', 'Before:    I ~~has~~ ~~a~~ apple', 'After:     I **have** **an** apple', 'Why:       agreement', '', ''].join('\n'))
})

test('the prompt asks natural to say what the writer meant, and counts wordiness as a mistake', async ($, on) => {
  const asked: string[] = []
  on('command.register', () => ({ value: { command: 'english-coach' } }))
  on('ui.place', () => ({ value: { isPlaced: true, requestId: 'row' } }))
  on('ui.panes', () => ({ value: [] }))
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { HOME: '/home/me' })
  on('fs.read', () => ({ value: '' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('model.complete', (_: unknown, e: { system?: string }) => (asked.push(String(e.system)), { value: { isAnswered: true, text: '{"corrections":[]}', usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('prompt.submit', (_: unknown, e: { text: string }) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'I has a apple', wait: false, origin: { kind: 'composer' } })
  await clock.advance(0)
  expect(asked[0]).toContain('what the writer meant to say')
  expect(asked[0]).toContain('wordy, roundabout or awkwardly structured')
  expect(asked[0]).toContain('are not style')
  expect(asked[0]).toContain('the fewest changes that fix it') // the after rule is unchanged
})
