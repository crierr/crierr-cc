import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { cells, findImages, gifDelays, hash, isAnimatedSvg, loopMs, paragraphEnd, pngSize } from '../hooks/register'

// A PNG's first 24 bytes: signature, IHDR length and type, then 640 by 480.
const HEAD = btoa('\x89PNG\r\n\x1a\n' + String.fromCharCode(0, 0, 0, 13) + 'IHDR' + String.fromCharCode(0, 0, 2, 128, 0, 0, 1, 224))
// The same, 240 by 180: a frame smaller than its SVG.
const SMALL = btoa('\x89PNG\r\n\x1a\n' + String.fromCharCode(0, 0, 0, 13) + 'IHDR' + String.fromCharCode(0, 0, 0, 240, 0, 0, 0, 180))
const JPEG = btoa('\xff\xd8\xff\xe0' + '\0'.repeat(20))

test('finds markdown images, URLs and bare paths, once each, outside fenced code', async () => {
  const text = [
    'See ![chart](out/chart.png "Chart") and https://example.com/a/b.jpg?x=1.',
    'Saved to `/tmp/shot.webp`, also ~/Desktop/pic.GIF and ./logo.png, again out/chart.png.',
    '```sh',
    'convert in.png out.png',
    '```',
    'Not images: notes.txt, image.pngx, http://example.com/page',
  ].join('\n')
  expect(findImages(text)).toEqual(['out/chart.png', 'https://example.com/a/b.jpg?x=1', '/tmp/shot.webp', '~/Desktop/pic.GIF', './logo.png'])
  expect(findImages('logo.svg, photo.AVIF and icon.svgz')).toEqual(['logo.svg', 'photo.AVIF'])
  expect(findImages('a.png then ![b](b.png) then https://x.io/c.png')).toEqual(['a.png', 'b.png', 'https://x.io/c.png'])
  expect(findImages('file:///Users/me/My%20Pic.png')).toEqual(['file:///Users/me/My%20Pic.png'])
})

test('a paragraph ends at a blank line or a fence, else at the text end', async () => {
  const text = 'a.png and\nmore\n\nnext\n```\ncode\n```'
  expect(paragraphEnd(text, 0)).toBe(text.indexOf('\n\n'))
  expect(paragraphEnd(text, text.indexOf('next'))).toBe(text.indexOf('\n```'))
  expect(paragraphEnd('only a.png', 0)).toBe(10)
})

test('reads a PNG size, refuses other bytes, and fits it to the rows', async () => {
  expect(pngSize(HEAD)).toEqual({ width: 640, height: 480 })
  expect(pngSize(JPEG)).toBe(null)
  expect(cells(640, 480, 200, 20)).toEqual({ columns: 53, rows: 20 })
  expect(cells(160, 80, 200, 20)).toEqual({ columns: 20, rows: 5 })
})

test('tells animated SVGs from still ones, and reads loop lengths and GIF delays', async () => {
  expect(isAnimatedSvg('<svg><circle><animate attributeName="r" dur="2s"/></circle></svg>')).toBe(true)
  expect(isAnimatedSvg('<svg><g><animateTransform type="rotate"/></g></svg>')).toBe(true)
  expect(isAnimatedSvg('<svg><style>@keyframes spin { to { transform: rotate(1turn) } }</style></svg>')).toBe(true)
  expect(isAnimatedSvg('<svg><rect class="animated-ish" width="2"/><settings/></svg>')).toBe(false)
  expect(loopMs('<animate dur="2s"/><animate dur="500ms"/>')).toBe(2000)
  expect(loopMs('<style>.a { animation: spin 3.5s linear infinite }</style>')).toBe(3500)
  expect(loopMs('<animate dur="indefinite"/>')).toBe(2000)
  expect(loopMs('<animate dur="5min"/>')).toBe(10_000)
  expect(gifDelays('5\n0\n1\n12\n')).toEqual([50, 100, 100, 120])
})

type Files = Record<string, string> // path -> first bytes, base64

function world(on: On, files: Files, curl = { exitCode: 0, stdout: 'image/png', stderr: '' }) {
  const argv: string[][] = []
  const writes: Record<string, string> = {}
  on('fs.write', (_$, e) => { writes[e.path] = e.text; return { value: undefined } })
  on('env.get', (_$, e) => ({ value: e.name === 'TMPDIR' ? '/tmp-x' : e.name === 'HOME' ? '/home/me' : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('session.cwd', () => ({ value: '/proj' }))
  on('fs.stat', (_$, e) => (e.path in files ? { value: { kind: 'file', size: 100, mtimeMs: 7, isLink: false } } : { deny: 'ENOENT' }) as never)
  on('fs.read', (_$, e) => ({ value: e.as === 'bytes' ? { base64: files[e.path] ?? '' } : atob(files[e.path] ?? '') }) as never)
  on('process.run', (_$, e) => {
    argv.push([...e.argv])
    const out = e.argv.includes('-o') ? e.argv[e.argv.indexOf('-o') + 1] : e.argv.includes('--out') ? e.argv[e.argv.indexOf('--out') + 1] : undefined
    if (e.argv[0] === 'curl' && out) files[out] = files['web'] ?? HEAD
    if (e.argv[0] === 'sips' && out) files[out] = HEAD
    // magick writing frames: a GIF's are counted by identify below (3), an SVG sheet's by its tiles.
    const pattern = e.argv[0] === 'magick' && e.argv.at(-1)?.includes('%03d') ? e.argv.at(-1)! : undefined
    if (pattern) for (let i = 0; i < (e.argv.includes('-crop') ? 20 : 3); i++) files[pattern.replace('%03d', String(i).padStart(3, '0'))] = e.argv.includes('-crop') ? SMALL : HEAD
    if (e.argv[0] === 'mv') files[e.argv[3]!] = files[e.argv[2]!]!
    const stdout = e.argv[1] === 'identify' ? '5\n0\n3\n' : e.argv[0] === 'sh' ? '/x/chrome\n' : ''
    const r = e.argv[0] === 'curl' ? curl : { exitCode: 0, stdout, stderr: '' }
    return { value: { ...r, isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return { argv, writes }
}

const settle = async () => { for (let i = 0; i < 500; i++) await null }
const reply = (text: string) => ({ plugin: 'image-inline', component: 'AssistantMessage', requestId: 'm1', props: { text, isFirstOfReply: true } }) as const

test('a local PNG named in a reply is drawn under it; a missing one draws nothing', async ($, on) => {
  const { argv } = world(on, { '/proj/out/chart.png': HEAD })
  const ui = await $.ui.mount({ ...reply('Made out/chart.png and gone.png.'), surface: 'terminal' })
  await settle()
  const img = await ui.find({ type: 'Image' })
  expect(img?.props).toMatchObject({ source: { file: '/proj/out/chart.png', format: 'png' } })
  expect((await ui.find({ type: 'Link' }))?.props.href).toBe('file:///proj/out/chart.png') // the ↗ icon: a hyperlink for Rex's Quick Look
  await ui.press({ key: `open-${hash('out/chart.png')}` })
  expect(argv.at(-1)).toEqual(['open', '/proj/out/chart.png']) // the open button opens the original
  await ui.press({ key: `copy-${hash('out/chart.png')}` })
  expect(argv.at(-1)?.[0]).toBe('osascript') // ⎘ copy puts the image itself on the clipboard
  expect(argv.at(-1)?.at(-1)).toBe('/proj/out/chart.png')
  expect((await ui.find({ type: 'Text', text: /chart\.png/ }))).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /gone\.png/ }))).toBe(undefined)
  expect(argv.some(a => a[0] === 'sips' || a[0] === 'curl')).toBe(false)
  await ui.unmount()
})

test('an SVG is turned into a PNG with sips too', async ($, on) => {
  const { argv } = world(on, { '/proj/logo.svg': btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>') })
  const ui = await $.ui.mount({ ...reply('See logo.svg'), surface: 'terminal' })
  await settle()
  expect(argv.find(a => a[0] === 'sips')?.slice(0, 5)).toEqual(['sips', '-s', 'format', 'png', '/proj/logo.svg'])
  expect(await ui.find({ type: 'Image' })).toBeDefined()
  await ui.unmount()
})

test('a JPEG is turned into a PNG with sips first', async ($, on) => {
  const { argv } = world(on, { '/home/me/pic.jpg': JPEG })
  const ui = await $.ui.mount({ ...reply('Here: ~/pic.jpg'), surface: 'terminal' })
  await settle()
  const out = `/tmp-x/claude-image-inline/s1-${hash('~/pic.jpg')}.png`
  expect(argv.find(a => a[0] === 'sips')).toEqual(['sips', '-s', 'format', 'png', '/home/me/pic.jpg', '--out', out])
  expect((await ui.find({ type: 'Image' }))?.props).toMatchObject({ source: { file: out } })
  await ui.press({ key: `open-${hash('~/pic.jpg')}` })
  expect(argv.at(-1)).toEqual(['open', '/home/me/pic.jpg']) // the original, not the converted PNG
  await ui.unmount()
})

test('web images wait for Load by default, then are fetched and drawn', async ($, on) => {
  const { argv } = world(on, {})
  const ui = await $.ui.mount({ ...reply('Logo: https://example.com/logo.png'), surface: 'terminal' })
  await settle()
  expect(argv.length).toBe(0)
  const key = `load-${hash('https://example.com/logo.png')}`
  expect((await ui.find({ key }))?.text).toBe('Load image from example.com')
  await ui.press({ key })
  await settle()
  expect(argv[1]?.[0]).toBe('curl')
  expect(await ui.find({ type: 'Image' })).toBeDefined()
  await ui.press({ key: `open-${hash('https://example.com/logo.png')}` })
  expect(argv.at(-1)).toEqual(['open', 'https://example.com/logo.png'])
  await ui.unmount()
})

test('a web answer that is not an image says so', { options: { web: 'always' } }, async ($, on) => {
  world(on, {}, { exitCode: 0, stdout: 'text/html; charset=utf-8', stderr: '' })
  const ui = await $.ui.mount({ ...reply('https://example.com/fake.png'), surface: 'terminal' })
  await settle()
  expect((await ui.find({ type: 'Text', text: /No preview/ }))?.text).toBe('No preview: not an image (text/html)')
  await ui.unmount()
})

test('local only never fetches, and other surfaces draw the reply alone', { options: { web: 'local only' } }, async ($, on) => {
  const { argv } = world(on, { '/proj/a.png': HEAD })
  const ui = await $.ui.mount({ ...reply('https://example.com/logo.png'), surface: 'terminal' })
  await settle()
  expect(argv.length).toBe(0)
  expect(await ui.find({ type: 'Button' })).toBe(undefined)
  await ui.unmount()
  const desk = await $.ui.mount({ ...reply('a.png'), surface: 'desktop' })
  await settle()
  expect(await desk.find({ type: 'Image' })).toBe(undefined)
  await desk.unmount()
})

test('each image is drawn right after the paragraph that names it', async ($, on) => {
  world(on, { '/proj/a.png': HEAD, '/proj/b.png': HEAD })
  const ui = await $.ui.mount({ ...reply('First a.png here.\n\nMiddle text.\n\nThen b.png.\n\nThe end.'), surface: 'terminal' })
  await settle()
  const kids = ((await ui.drawn()) as { children: { type: string; children?: { type?: string; children?: { props?: { source?: { file: string } } }[] }[] }[] }).children
  // The engine's text, a, the engine's text, b, the engine's text: three pieces of the reply around the two images.
  expect(kids.map(k => k.type === 'engine' || k.children![0]!.type === 'engine' ? 'text' : k.children![0]!.children![0]!.props!.source!.file)).toEqual(['text', '/proj/a.png', 'text', '/proj/b.png', 'text'])
  await ui.unmount()
})

test('at most maxImages per block', { options: { maxImages: 1 } }, async ($, on) => {
  world(on, { '/proj/a.png': HEAD, '/proj/b.png': HEAD })
  const ui = await $.ui.mount({ ...reply('a.png b.png'), surface: 'terminal' })
  await settle()
  expect((await ui.findAll({ type: 'Image' })).length).toBe(1)
  await ui.unmount()
})

const GIF = btoa('GIF89a' + '\0'.repeat(18))

test('an animated GIF is split into frames that play by blit until the Image is gone', async ($, on) => {
  const clock = mock.clock(on)
  const { argv } = world(on, { '/proj/spin.gif': GIF })
  const blits: string[] = []
  let gone = false
  on('ui.blit', (_$, e) => { blits.push((e as { source: { file: string } }).source.file); return { value: gone ? { deny: 'not mounted' } : {} } })
  const ui = await $.ui.mount({ ...reply('Look: spin.gif'), surface: 'terminal', viewport: { columns: 80, rows: 40 } })
  await clock.settle()
  const base = `/tmp-x/claude-image-inline/s1-${hash('spin.gif')}`
  expect(argv.find(a => a[1] === 'identify')).toEqual(['magick', 'identify', '-format', '%T\n', '/proj/spin.gif'])
  expect(argv.find(a => a.includes('-coalesce'))).toEqual(['magick', '/proj/spin.gif', '-coalesce', `${base}-%03d.png`])
  expect((await ui.find({ type: 'Image' }))?.props).toMatchObject({ source: { file: `${base}-000.png` } })
  await clock.advance(50) // frame 0 shows 50 ms, then 1 (100 ms), then 2 (30 ms)
  expect(blits).toEqual([`${base}-001.png`])
  await clock.advance(100)
  await clock.advance(30)
  expect(blits.slice(1)).toEqual([`${base}-002.png`, `${base}-000.png`])
  const click = { button: 'left', in: `click-${hash('spin.gif')}` } as const
  await ui.resize({ columns: 53, rows: 20, in: click.in })
  for (const columns of [76, 53]) { // large, then small: the frames play on under the same key
    await ui.pointer({ type: 'up', x: 1, y: 1, ...click })
    expect((await ui.find({ type: 'Image' }))?.props).toMatchObject({ key: `img-${hash('spin.gif')}`, columns })
    await clock.advance(50)
    expect(blits.at(-1)).toBe(`${base}-001.png`)
    await clock.advance(130)
    expect(blits.at(-1)).toBe(`${base}-000.png`)
  }
  const played = blits.length
  gone = true
  await clock.advance(50)
  await clock.advance(1000)
  expect(blits.length).toBe(played + 1)
  await ui.unmount()
})

test('an animated SVG is drawn by one Chrome run into a sheet of frames; a still one is not', async ($, on) => {
  mock.clock(on)
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><circle r="9"><animate attributeName="r" values="9;20;9" dur="1s" repeatCount="indefinite"/></circle><script>alert(1)</script></svg>'
  const { argv, writes } = world(on, { '/proj/orbit.svg': btoa(svg), '/proj/still.svg': btoa('<svg xmlns="http://www.w3.org/2000/svg"/>') })
  const ui = await $.ui.mount({ ...reply('orbit.svg and still.svg'), surface: 'terminal' })
  await ui.find({ type: 'Image' })
  for (let i = 0; i < 20; i++) await null
  const base = `/tmp-x/claude-image-inline/s1-${hash('orbit.svg')}`
  const runs = argv.filter(a => a[0] === '/x/chrome')
  expect(runs.length).toBe(1)
  // HEAD is 640 by 480: a frame at that size, 20 frames (1 s at 20 fps) in a 5 by 4 grid.
  expect(runs[0]).toContain('--window-size=3200,1920')
  expect(runs[0]).toContain(`file://${base}.html`)
  const page = writes[`${base}.html`]!
  expect(page.split('<animate ').length - 1).toBe(20)
  expect(page).toMatch(/script-src 'nonce-[^']+'/)
  expect(argv.find(a => a.includes('-crop'))).toEqual(['magick', `${base}.sheet.png`, '-crop', '640x480', '+repage', `${base}-%03d.png`])
  const images = await ui.findAll({ type: 'Image' })
  expect(images.map(i => (i.props.source as { file: string }).file)).toEqual([`${base}-000.png`, `/tmp-x/claude-image-inline/s1-${hash('still.svg')}.png`])
  // Sized as the SVG's 640 by 480 still, not its 240 by 180 frames (30 by 12).
  expect(images[0]!.props).toMatchObject({ columns: 53, rows: 20 })
  await ui.unmount()
})

test('a click makes a picture large, another small again, each reply apart; its buttons stay', async ($, on) => {
  const { argv } = world(on, { '/proj/a.png': HEAD, '/proj/b.png': SMALL })
  const at = { surface: 'terminal', viewport: { columns: 124, rows: 40 } } as const
  const ui = await $.ui.mount({ ...reply('a.png\n\nb.png'), ...at })
  const other = await $.ui.mount({ ...reply('b.png'), ...at, requestId: 'm2' })
  await settle()
  const sizes = async (of: typeof ui) => (await of.findAll({ type: 'Image' })).map(i => [i.props.columns, i.props.rows])
  const click = `click-${hash('b.png')}`
  const left = { button: 'left', in: click } as const
  await ui.resize({ columns: 30, rows: 12, in: click })
  await ui.pointer({ type: 'up', x: -1, y: 2, ...left }) // let go off the picture: no click
  await ui.pointer({ type: 'up', x: 2, y: 2, button: 'right', in: click })
  expect(await sizes(ui)).toEqual([[53, 20], [30, 12]])
  await ui.pointer({ type: 'up', x: 2, y: 2, ...left })
  expect(await sizes(ui)).toEqual([[53, 20], [107, 40]]) // past 2 px a cell, to the terminal's height
  expect(await sizes(other)).toEqual([[30, 12]])
  await ui.press({ key: `open-${hash('b.png')}` })
  expect(argv.at(-1)).toEqual(['open', '/proj/b.png'])
  await ui.pointer({ type: 'up', x: 2, y: 2, ...left })
  expect(await sizes(ui)).toEqual([[53, 20], [30, 12]])
  await ui.unmount()
  await other.unmount()
})

test('an image Claude read directly shows only ▸ show until pressed; one read in a REPL script, an animated GIF and an unread image still draw', async ($, on) => {
  mock.clock(on)
  world(on, { '/proj/a.png': HEAD, '/proj/b.png': HEAD, '/proj/failed.png': HEAD, '/proj/nested.png': HEAD, '/proj/headless.png': HEAD, '/proj/spin.gif': GIF })
  on('tool.call', (_$, e) => ({ result: { type: 'image' }, isError: (e as { file_path: string }).file_path.includes('failed') }) as never)
  for (const name of ['a.png', 'failed.png', 'spin.gif']) await $.tool.call({ tool: 'Read', file_path: `/proj/${name}` })
  await $.tool.call({ tool: 'Read', file_path: '/proj/nested.png', tool_use_id: 'repl_1' })
  await $.tool.call({ tool: 'Read', file_path: '/proj/headless.png', tool_use_id: 'toolu_cc_1' })
  const ui = await $.ui.mount({ ...reply('a.png\n\nnested.png\n\nfailed.png\n\nspin.gif'), surface: 'terminal' })
  const unread = await $.ui.mount({ ...reply('b.png\n\nheadless.png'), surface: 'terminal', requestId: 'm3' })
  const other = await $.ui.mount({ ...reply('a.png'), surface: 'terminal', requestId: 'm2' })
  await settle()
  const drawn = async (of: typeof ui) => (await of.findAll({ type: 'Image' })).map(i => i.props.key)
  const img = (name: string) => `img-${hash(name)}`
  const show = { key: `show-${hash('a.png')}` }
  const rest = [img('nested.png'), img('failed.png'), img('spin.gif')]
  expect(await drawn(ui)).toEqual(rest)
  expect(await drawn(unread)).toEqual([img('b.png'), img('headless.png')])
  expect(await ui.find({ key: `show-${hash('nested.png')}` })).toBe(undefined)
  expect((await ui.find(show))?.text).toBe('▸ show')
  expect(await ui.find({ key: `show-${hash('spin.gif')}` })).toBe(undefined)
  await ui.press(show)
  expect(await drawn(ui)).toEqual([img('a.png'), ...rest])
  expect(await ui.find({ key: `open-${hash('a.png')}` })).toBeTruthy()
  expect((await ui.find(show))?.text).toBe('▾ hide')
  expect(await drawn(other)).toEqual([]) // each reply apart
  await ui.press(show)
  expect(await drawn(ui)).toEqual(rest)
  await ui.unmount()
  await unread.unmount()
  await other.unmount()
})

test('with REPL-read images on "show button", a REPL read shows ▸ show too; GIFs, SVGs and subagent reads still draw', { options: { replReads: 'show button' } }, async ($, on) => {
  mock.clock(on)
  const svg = btoa('<svg xmlns="http://www.w3.org/2000/svg"><animate dur="1s"/></svg>')
  world(on, { '/proj/a.png': HEAD, '/proj/b.png': HEAD, '/proj/sub.png': HEAD, '/proj/spin.gif': GIF, '/proj/orbit.svg': svg })
  on('tool.call', () => ({ result: { type: 'image' } }) as never)
  await $.tool.call({ tool: 'Read', file_path: '/proj/a.png', tool_use_id: 'repl_1' })
  await $.tool.call({ tool: 'Read', file_path: '/proj/b.png', tool_use_id: 'toolu_cc_1' })
  await $.tool.call({ tool: 'Read', file_path: '/proj/sub.png', tool_use_id: 'repl_2', agentId: 'agent-1' } as never)
  for (const name of ['spin.gif', 'orbit.svg']) await $.tool.call({ tool: 'Read', file_path: `/proj/${name}`, tool_use_id: 'repl_3' })
  const ui = await $.ui.mount({ ...reply('a.png b.png sub.png spin.gif'), surface: 'terminal' })
  const vector = await $.ui.mount({ ...reply('orbit.svg'), surface: 'terminal', requestId: 'm2' })
  await settle()
  const drawn = async (of: typeof ui) => (await of.findAll({ type: 'Image' })).map(i => i.props.key)
  const img = (name: string) => `img-${hash(name)}`
  expect(await drawn(ui)).toEqual([img('sub.png'), img('spin.gif')])
  expect(await drawn(vector)).toEqual([img('orbit.svg')])
  expect((await ui.find({ key: `show-${hash('b.png')}` }))?.text).toBe('▸ show b.png')
  await ui.press({ key: `show-${hash('a.png')}` })
  expect(await drawn(ui)).toEqual([img('a.png'), img('sub.png'), img('spin.gif')])
  await ui.unmount()
  await vector.unmount()
})

test('▸ show stands alone for one image in a paragraph; several get file names, full paths when the names match', { options: { maxImages: 9 } }, async ($, on) => {
  mock.clock(on)
  const paths = ['one/solo.png', 'two/beach.png', 'two/coast.png', 'x/same.png', 'y/same.png', 'z/logo.png']
  world(on, Object.fromEntries(paths.map(p => [`/proj/${p}`, HEAD])))
  on('tool.call', () => ({ result: { type: 'image' } }) as never)
  for (const p of paths) await $.tool.call({ tool: 'Read', file_path: `/proj/${p}` })
  const text = 'one/solo.png and gone.png\n\ntwo/beach.png two/coast.png\n\nx/same.png y/same.png\n\nz/logo.png https://example.com/a/logo.png?v=2'
  const ui = await $.ui.mount({ ...reply(text), surface: 'terminal' })
  await settle()
  const labels = (await ui.findAll({ type: 'Text', text: /\.png$/ })).map(t => t.text)
  expect(labels).toEqual(['beach.png', 'coast.png', 'x/same.png', 'y/same.png', 'z/logo.png']) // the unfetched URL still shows its Load box
  // The name is part of the button, so a click on it presses too.
  expect((await ui.find({ key: `show-${hash('two/beach.png')}` }))?.text).toBe('▸ show beach.png')
  expect((await ui.find({ key: `show-${hash('one/solo.png')}` }))?.text).toBe('▸ show')
  // Rows stack: every row but a paragraph's first takes back the list's blank line.
  type Node = { props?: { gap?: number; marginTop?: number }; children?: Node[] }
  const lists = ((await ui.drawn()) as Node).children!.filter(k => k.props?.gap === 1)
  expect(lists.map(l => l.children!.map(c => c.props!.marginTop ?? 0))).toEqual([[0], [0, -1], [0, -1], [0, 0]])
  await ui.unmount()
})
