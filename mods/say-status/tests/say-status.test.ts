import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { keepOnClear } from '../hooks/register'
import { clean, parseReply, parseVoices, pickVoice, sayArgv } from '../hooks/speak'
import type { Voice } from '../hooks/speak'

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

// The kit runs no real process, so this checks the script only: one kept lock file for every session, and no voice or text in it.
test('say waits its turn under one lock, whatever the voice and text', () => {
  const script = sayArgv('', 'hi')[2]
  expect(script).toMatch(/^lockf -k "\$HOME\/Library\/Caches\/say-status\.lock" "\$@" .*&$/)
  expect(sayArgv('Samantha', 'other')[2]).toBe(script)
})

// A cut of the real `say -v ?`: novelty voices, a Premium and an Enhanced Korean next to normal ones, a language with no voice of the region.
const LIST = [
  'Albert              en_US    # Hello! My name is Albert.',
  'Eddy (Korean (South Korea)) ko_KR    # 안녕하세요. 제 이름은 Eddy입니다.',
  'Eddy (English (US)) en_US    # Hello! My name is Eddy.',
  'Fred                en_US    # Hello! My name is Fred.',
  'Jian (Premium)      ko_KR    # 안녕하세요. 제 이름은 지안입니다.',
  'Moira               en_IE    # Hello! My name is Moira.',
  'Samantha (English (US)) en_US    # Hello! My name is Samantha.',
  'Whisper             en_US    # Hello! My name is Whisper.',
  'Yuna (Enhanced)     ko_KR    # 안녕하세요. 제 이름은 유나입니다.',
  'Zosia               pl_PL    # Witaj, nazywam się Zosia.',
].join('\n')
const VOICES = parseVoices(LIST)

test('the locale is parsed strictly from the start of the reply', () => {
  expect(parseReply('ko_KR: 로그인 리다이렉트 고침, 테스트 통과')).toEqual({ locale: 'ko_KR', sentence: '로그인 리다이렉트 고침, 테스트 통과' })
  expect(parseReply(' en_US:fixed the login redirect')).toEqual({ locale: 'en_US', sentence: 'fixed the login redirect' })
  expect(parseReply('fixed the login redirect')).toEqual({ locale: '', sentence: 'fixed the login redirect' })
  for (const bad of ['ko-KR: hi', 'KO_KR: hi', 'ko_kr: hi', 'kor_KR: hi', 'ko_KR hi', 'said ko_KR: hi']) expect(parseReply(bad)).toEqual({ locale: '', sentence: bad })
})

test('say -v ? is parsed into names, with parentheses and spaces, and locales', () => {
  expect(VOICES).toHaveLength(10)
  expect(VOICES[1]).toEqual({ name: 'Eddy (Korean (South Korea))', locale: 'ko_KR' })
  expect(VOICES[4]).toEqual({ name: 'Jian (Premium)', locale: 'ko_KR' })
  expect(parseVoices('garbage\n\n')).toEqual([])
})

test('the voice for a locale: Premium over Enhanced over normal, novelty skipped, language fallback, else default', () => {
  const pick = (voices: Voice[], locale: string, override = '') => pickVoice(voices, locale, override, 'xx') // no default language: all auto-pick
  expect(pick(VOICES, 'ko_KR')).toBe('Jian (Premium)')
  expect(pick(VOICES.filter(v => v.name !== 'Jian (Premium)'), 'ko_KR')).toBe('Yuna (Enhanced)')
  expect(pick(VOICES.filter(v => !v.name.match(/Jian|Yuna/)), 'ko_KR')).toBe('Eddy (Korean (South Korea))')
  expect(pick(VOICES, 'en_US')).toBe('Eddy (English (US))') // Albert, Fred, Whisper are novelty
  expect(pick(VOICES, 'en_GB')).toBe('Eddy (English (US))') // no en_GB: the language
  expect(pick(VOICES, 'en_IE')).toBe('Moira') // the full locale beats the language
  expect(pick(VOICES, 'fr_FR')).toBe('')
  expect(pick([], 'ko_KR')).toBe('')
  expect(pick(VOICES.filter(v => v.locale.startsWith('en')), 'en_US')).not.toBe('Albert')
})

test('the voice option only overrides its own locale', () => {
  const pick = (locale: string, override: string) => pickVoice(VOICES, locale, override, 'en')
  expect(pick('en_US', 'Samantha')).toBe('Samantha')
  expect(pick('ko_KR', 'Samantha')).toBe('Jian (Premium)')
  expect(pick('en_GB', 'Samantha')).toBe('') // the default language: no auto-pick
  expect(pick('ko_KR', 'Yuna (Enhanced)')).toBe('Yuna (Enhanced)')
  expect(pick('', 'Samantha')).toBe('Samantha') // no locale: the option as before
  expect(pick('', '')).toBe('')
  expect(pick('ko_KR', 'Nobody')).toBe('Jian (Premium)') // not in the list: no locale to compare
})

test('the default language is said with the default voice, never auto-picked', () => {
  expect(pickVoice(VOICES, 'en_US', '', 'en')).toBe('') // English voices exist
  expect(pickVoice(VOICES, 'en_IE', '', 'en')).toBe('')
  expect(pickVoice(VOICES, 'en_US', 'Samantha', 'en')).toBe('Samantha') // the option still wins
  expect(pickVoice(VOICES, 'ko_KR', '', 'en')).toBe('Jian (Premium)')
  expect(pickVoice(VOICES, 'ko_KR', '', 'ko')).toBe('') // another default language
  expect(pickVoice(VOICES, 'ko_KR', 'Yuna (Enhanced)', 'ko')).toBe('Yuna (Enhanced)')
  expect(pickVoice(VOICES, 'en_US', '', 'ko')).toBe('Eddy (English (US))')
  expect(pickVoice(VOICES, 'en_US', '', '')).toBe('Eddy (English (US))') // empty: no default language
})

const run = ($: any, args: string) => $.command.run({ command: 'say', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } }) as Promise<{ text: string }>

// Boots the mod, then sends /say on unless isOn is false (a session starts off); resolves what ran and what Haiku was asked.
async function boot($: any, on: any, env: Record<string, string> = {}, reply = 'fixed the login redirect, tests pass', isOn = true) {
  const runs: string[][] = []
  const lists: string[][] = []
  const asked: { system: string; prompt: string }[] = []
  on('command.register', () => ({ value: { command: 'say' } }))
  const clock = mock.clock(on)
  mock.env(on, { HOME: '/home/me', ...env })
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    if (e.argv[0] === 'say' && e.argv[2] === '?') return (lists.push(e.argv), { value: { ...OK, stdout: LIST } })
    return (runs.push(e.argv), { value: OK })
  })
  on('model.complete', (_: unknown, e: { system: string; prompt: string }) => (asked.push({ system: e.system, prompt: e.prompt }), { value: { isAnswered: true, text: reply, usage: USAGE } }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('turn.complete', (_: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('classic.Notification', () => ({}))
  on('classic.SessionStart', () => ({}))
  await $.session.start({ cwd: '/work/crierr-cc', surface: 'terminal', isInteractive: true })
  if (isOn) await run($, 'on')
  return { runs, asked, clock, lists }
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
  expect((await run($, 'on')).text).toBe('say is on')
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

test('a bare /say toggles and says the new state', async ($, on) => {
  await boot($, on, {}, undefined, false)
  expect((await run($, '')).text).toBe('say is on')
  expect((await run($, '  ')).text).toBe('say is off')
  expect((await run($, '')).text).toBe('say is on')
})

test('/say on and /say off are idempotent', async ($, on) => {
  const { runs, clock } = await boot($, on, {}, undefined, false)
  expect((await run($, 'on')).text).toBe('say is on')
  expect((await run($, 'ON')).text).toBe('say is on')
  await $.classic.Notification({ message: 'x', notification_type: 'idle_prompt' })
  await clock.advance(0)
  expect(runs).toHaveLength(1)
  expect((await run($, 'off')).text).toBe('say is off')
  expect((await run($, 'off')).text).toBe('say is off')
  await $.classic.Notification({ message: 'x', notification_type: 'idle_prompt' })
  await clock.advance(0)
  expect(runs).toHaveLength(1)
})

test('/say off silences both, on brings them back, anything else is usage', async ($, on) => {
  const { runs, clock } = await boot($, on)
  const say = (args: string) => run($, args)
  expect((await say('off')).text).toBe('say is off')
  await $.turn.complete(DONE)
  await $.classic.Notification({ message: 'x', notification_type: 'idle_prompt' })
  await clock.advance(0)
  expect(runs).toHaveLength(0)
  expect((await say('on')).text).toBe('say is on')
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

test('a Korean turn is said with the Premium Korean voice, and the voice list is read once per session', async ($, on) => {
  const { runs, lists, clock } = await boot($, on, {}, 'ko_KR: 로그인 리다이렉트 고침, 테스트 통과')
  await $.turn.complete(DONE)
  await clock.advance(0)
  await $.turn.complete(DONE)
  await clock.advance(0)
  expect(runs[0]?.slice(5)).toEqual(['-v', 'Jian (Premium)', '--', '로그인 리다이렉트 고침, 테스트 통과'])
  expect(runs).toHaveLength(2)
  expect(lists).toEqual([['say', '-v', '?']])
})

test('an English turn is said with the default voice (no -v), English being the default language', async ($, on) => {
  const en = await boot($, on, {}, 'en_US: fixed the login redirect')
  await $.turn.complete(DONE)
  await en.clock.advance(0)
  expect(en.runs[0]?.slice(5)).toEqual(['--', 'fixed the login redirect'])
})

test('with defaultLanguage ko, Korean gets the default voice', { options: { defaultLanguage: 'ko' } }, async ($, on) => {
  const ko = await boot($, on, {}, 'ko_KR: 고침')
  await $.turn.complete(DONE)
  await ko.clock.advance(0)
  expect(ko.runs[0]?.slice(5)).toEqual(['--', '고침'])
})

test('with defaultLanguage ko, an English turn gets Eddy', { options: { defaultLanguage: 'ko' } }, async ($, on) => {
  const en = await boot($, on, {}, 'en_US: fixed it')
  await $.turn.complete(DONE)
  await en.clock.advance(0)
  expect(en.runs[0]?.slice(5, 7)).toEqual(['-v', 'Eddy (English (US))'])
})

test('a reply with no locale is said whole with the default voice, and the list is not read', async ($, on) => {
  const { runs, lists, clock } = await boot($, on, {}, 'fixed the login redirect')
  await $.turn.complete(DONE)
  await clock.advance(0)
  expect(runs[0]?.slice(5)).toEqual(['--', 'fixed the login redirect'])
  expect(lists).toHaveLength(0)
})

test('the voice option wins for its own locale', { options: { voice: 'Samantha' } }, async ($, on) => {
  const en = await boot($, on, {}, 'en_US: all good')
  await $.turn.complete(DONE)
  await en.clock.advance(0)
  expect(en.runs[0]?.slice(5, 7)).toEqual(['-v', 'Samantha'])
})

test('with the voice option set, a Korean turn still gets the Korean voice', { options: { voice: 'Samantha' } }, async ($, on) => {
  const { runs, clock } = await boot($, on, {}, 'ko_KR: 고침')
  await $.turn.complete(DONE)
  await clock.advance(0)
  expect(runs[0]?.slice(5, 7)).toEqual(['-v', 'Jian (Premium)'])
})

const BAND = {
  plugin: 'say-status',
  surface: 'terminal',
  component: 'AbovePromptList',
  props: { rows: [], hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

// The band's Buttons, then Text: what the band reads like left to right.
async function band($: Engine, props: object = {}) {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, ...props } })
  const buttons = await ui.findAll({ type: 'Button' })
  const texts = await ui.findAll({ type: 'Text' })
  await ui.unmount()
  return [...buttons, ...texts].map(t => t.text).join('')
}
test('the band: nothing while off, 🗣️ while on, none under a survey, pressing it turns speaking off', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_$: unknown, e: { text: string }) => (toasts.push(e.text), { value: undefined }))
  await boot($, on, {}, undefined, false)
  expect(await band($)).toBe('')
  await run($, 'on')
  expect(await band($)).toContain('🗣️')
  expect(await band($, { hasSurvey: true })).toBe('')
  const ui = await $.ui.mount(BAND)
  await ui.press({ key: 'say' })
  await ui.unmount()
  expect(toasts).toEqual(['say off'])
  expect(await band($)).toBe('')
  expect((await run($, '')).text).toBe('say is on') // the press left it off, so a toggle turns it on
})

// What /clear did in a session: session.load with no id and no rows, and inside its next() $.state emptied
// (read as never written, version 0); no session.start, no classic.SessionStart. The kit cannot stand for core
// on session.load (it must hand up core's { id }), so the hook runs against an in-memory $.state.
function session(value?: boolean) {
  let s: { value?: boolean; version: number } = { value, version: value === undefined ? 0 : 1 }
  const $ = {
    state: {
      get: async () => s,
      set: async (_: unknown, v: boolean, o?: { ifVersion?: number }) =>
        o?.ifVersion !== undefined && o.ifVersion !== s.version ? { isSet: false, version: s.version } : ((s = { value: v, version: s.version + 1 }), { isSet: true, version: s.version }),
    },
  } as any
  const swap = async () => ((s = { version: 0 }), { id: 'new' })
  const load = (e: object, next = swap) => keepOnClear($, e as any, next as any)
  return { load, now: () => s.value }
}

test('/say on, /clear: still on', async () => {
  const { load, now } = session(true)
  expect(await load({ messages: [] })).toEqual({ id: 'new' })
  expect(now()).toBe(true)
  await load({})
  expect(now()).toBe(true) // twice
})

test('/say off, /clear: still off; never turned on, /clear: off', async () => {
  const off = session(false)
  await off.load({ messages: [] })
  expect(off.now()).toBe(false)
  const unset = session()
  await unset.load({ messages: [] })
  expect(unset.now()).toBe(false)
})

test('a resume, a branch, a rewind or a skipped swap is not a clear', async () => {
  for (const e of [{ id: 'other' }, { messages: [{}] }, { id: 'this', messages: [{}] }]) {
    const { load, now } = session(true)
    await load(e)
    expect(now()).toBeUndefined() // left as the swap left it
  }
  const skipped = session(true)
  expect(await skipped.load({ messages: [] }, async () => ({ skip: 'no' }) as any)).toEqual({ skip: 'no' })
  expect(skipped.now()).toBe(true)
})
