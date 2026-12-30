import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { Shot } from '../types'

/** Prepared images, by `hash(target)`. */
const shots = atom({ plugin: 'image-inline', key: 'shots' } as const, {} as Record<string, Shot>, { shape: 'shots-1' })
/** Web images the person pressed Load on, by `hash(target)`. */
const allowed = atom({ plugin: 'image-inline', key: 'allowed' } as const, {} as Record<string, true>, { shape: 'allowed-1' })
/** Pictures a click made large, by `requestId key`: the same image in two replies toggles apart. */
const large = atom({ plugin: 'image-inline', key: 'large' } as const, {} as Record<string, boolean>, { shape: 'large-1' })
/** Images Claude read, by absolute path, to show as ▸ show: direct Reads, and REPL-script ones when the setting asks. */
const seen = atom({ plugin: 'image-inline', key: 'seen' } as const, {} as Record<string, true>, { shape: 'seen-1' })
/** Read images a press on ▸ show drew, by `requestId key`. */
const shown = atom({ plugin: 'image-inline', key: 'shown' } as const, {} as Record<string, boolean>, { shape: 'shown-1' })

const EXT = String.raw`\.(?:png|jpe?g|gif|webp|avif|svg)`
const MARKDOWN = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
const URL_RE = new RegExp(String.raw`\b(?:https?|file)://[^\s<>()\`'"]+?${EXT}(?:\?[^\s<>()\`'"]*[^\s<>()\`'".,;:!?])?(?=[\s<>()\`'".,;:!?]|$)`, 'gi')
const PATH_RE = new RegExp(String.raw`(?:^|[\s(\`'"])((?:~|\.{1,2})?/?(?:[\w@%+=:,.-]+/)*[\w@%+=:,.-]+${EXT})(?=[\s)\`'".,;:!?]|$)`, 'gim')
const FENCE = /^ {0,3}(`{3,}|~{3,})/

/** The images markdown names, once each, by where each first appears: markdown images, URLs, then bare paths. Fenced code is skipped. */
export function imageSpots(text: string): Map<string, number> {
  // Fenced lines and each pass's hits are blanked with as many spaces, so every index stays the text's own.
  const blank = (s: string) => ' '.repeat(s.length)
  let fence = ''
  const body = text.split('\n').map(line => {
    const run = FENCE.exec(line)?.[1]
    if (fence) {
      if (run && run[0] === fence[0] && run.length >= fence.length) fence = ''
      return blank(line)
    }
    if (run) fence = run
    return run ? blank(line) : line
  }).join('\n')
  const hits: [number, string][] = []
  for (const m of body.matchAll(MARKDOWN)) hits.push([m.index, m[1]!])
  const rest = body.replace(MARKDOWN, blank)
  for (const m of rest.matchAll(URL_RE)) hits.push([m.index, m[0]])
  for (const m of rest.replace(URL_RE, blank).matchAll(PATH_RE)) hits.push([m.index, m[1]!])
  const ends = new RegExp(`${EXT}(?:\\?.*)?$`, 'i')
  const spots = new Map<string, number>()
  for (const [at, target] of hits.sort((a, b) => a[0] - b[0])) if (ends.test(target) && !spots.has(target)) spots.set(target, at)
  return spots
}

/** The images markdown names, in order, once each. */
export const findImages = (text: string) => [...imageSpots(text).keys()]

/** Where the paragraph holding `at` ends: before the next blank line or fence line, else the text's end. */
export function paragraphEnd(text: string, at: number) {
  const re = /\n(?=[ \t]*(?:\n|$)| {0,3}(?:`{3,}|~{3,}))/g
  re.lastIndex = at
  return re.exec(text)?.index ?? text.length
}

export const isWeb = (target: string) => /^https?:\/\//i.test(target)

const fileName = (target: string) => (target.includes('://') ? target.replace(/[?#].*$/, '') : target).split('/').pop()!

/** djb2, base 36: a short stable name for a target. */
export function hash(s: string) {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** Width and height from a PNG's first 24 bytes as base64, or null when they are no PNG. */
export function pngSize(base64: string) {
  const b = atob(base64)
  if (b.length < 24 || b.slice(1, 4) !== 'PNG') return null
  const u32 = (at: number) => ((b.charCodeAt(at) << 24) | (b.charCodeAt(at + 1) << 16) | (b.charCodeAt(at + 2) << 8) | b.charCodeAt(at + 3)) >>> 0
  const size = { width: u32(16), height: u32(20) }
  return size.width && size.height ? size : null
}

/** Cells for a picture: at most `cols` wide and `maxRows` tall, and one column per `density` pixels; 0 fills the room. */
export function cells(width: number, height: number, cols: number, maxRows: number, density = 8) {
  // shortcut: takes a cell as about 8 by 16 px; other fonts stretch the picture a little.
  let columns = Math.max(1, Math.min(cols, 255, Math.ceil(width / density)))
  let rows = Math.max(1, Math.ceil((columns * height) / width / 2))
  if (rows > maxRows) {
    rows = Math.max(1, Math.min(maxRows, 255))
    columns = Math.max(1, Math.min(columns, Math.round((rows * 2 * width) / height)))
  }
  return { columns, rows }
}

const MAX_BYTES = 20 * 1024 * 1024

async function folder($: EngineInterface) {
  const tmp = ((await $.env.get('TMPDIR')) || '/tmp').replace(/\/+$/, '')
  return `${tmp}/claude-image-inline`
}

/** An absolute path for a local target: `file://`, `~` and relative paths resolved. */
async function localPath($: EngineInterface, target: string) {
  let p = target
  if (/^file:\/\//i.test(p)) p = decodeURIComponent(p.replace(/^file:\/\/(localhost)?/i, '').replace(/[?#].*$/, ''))
  if (p.startsWith('~/')) p = `${(await $.env.get('HOME')) ?? ''}${p.slice(1)}`
  if (!p.startsWith('/')) p = `${(await $.session.cwd()).replace(/\/+$/, '')}/${p.replace(/^\.\//, '')}`
  return p
}

async function head($: EngineInterface, file: string) {
  return (await $.fs.read(file, { as: 'bytes', offset: 0, length: 24 })).base64
}

const readSize = async ($: EngineInterface, file: string) => pngSize(await head($, file))

/** Whether an SVG's text animates: SMIL elements or CSS keyframes. */
export const isAnimatedSvg = (svg: string) => /<(?:animate|animateTransform|animateMotion|set)\b|@keyframes/i.test(svg)

/** An SVG's loop in ms: its longest SMIL `dur` or CSS animation time, else 2 s; 0.1 to 10 s. */
export function loopMs(svg: string) {
  const times = [...svg.matchAll(/\bdur\s*=\s*["']\s*([\d.]+)(ms|s|min)?|animation(?:-duration)?\s*:[^;}"']*?([\d.]+)(ms|s)\b/gi)]
    .map(m => Number(m[1] ?? m[3]) * ({ ms: 1, s: 1000, min: 60_000 }[(m[2] ?? m[4] ?? 's').toLowerCase() as 'ms'] ?? 1000))
    .filter(t => t > 0)
  return Math.min(10_000, Math.max(100, times.length ? Math.max(...times) : 2000))
}

/** GIF frame delays from `magick identify -format "%T\n"` (1/100 s), in ms; 0 and 1 play as 100 ms, as browsers do. */
export const gifDelays = (out: string) => out.trim().split('\n').filter(Boolean).map(t => (Number(t) > 1 ? Number(t) * 10 : 100))

const FPS = 20
const MAX_FRAMES = 60
// Frames at the SVG's own size up to this, so they aren't stretched blurry; 64 frames of 1024 square take about 4 s to draw and cut.
const CELL_PX = 1024

/** A headless Chrome to draw SVG frames: Playwright's headless shell, else Google Chrome; '' when neither. */
async function chrome($: EngineInterface) {
  const find = 'for c in "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "$1"/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell "$1"/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell; do [ -x "$c" ] && last="$c"; done; echo "$last"'
  return (await $.process.run(['sh', '-c', find, 'sh', (await $.env.get('HOME')) ?? ''])).stdout.trim()
}

/**
 * Frames of an animated GIF or SVG, written as `<base>-NNN.png`; null when it is still or cannot be split.
 * An SVG's still is already at `<base>.png` (sips), which gives its size.
 */
async function animate($: EngineInterface, src: string, base: string, isSvg: boolean): Promise<Shot | null> {
  try {
    let delays: number[]
    // An SVG's own size, not its smaller frames': the terminal stretches the frames to it.
    let size: { width: number; height: number } | undefined
    if (atob(await head($, src)).startsWith('GIF8')) {
      delays = gifDelays((await $.process.run(['magick', 'identify', '-format', '%T\n', src], { timeoutMs: 30_000 })).stdout)
      if (delays.length < 2) return null
      const run = await $.process.run(['magick', src, '-coalesce', `${base}-%03d.png`], { timeoutMs: 60_000 })
      if (run.exitCode !== 0) return null
    } else {
      if (!isSvg) return null
      const svg = await $.fs.read(src)
      const found = isAnimatedSvg(svg) && (await readSize($, `${base}.png`))
      const bin = found && (await chrome($))
      if (!found || !bin) return null
      size = found
      const loop = loopMs(svg)
      const scale = Math.min(1, CELL_PX / Math.max(size.width, size.height))
      const [w, h] = [Math.max(1, Math.round(size.width * scale)), Math.max(1, Math.round(size.height * scale))]
      const want = Math.min(MAX_FRAMES, Math.max(2, Math.round((loop / 1000) * FPS)))
      const cols = Math.ceil(Math.sqrt(want))
      const n = cols * Math.ceil(want / cols) // a full grid, so every tile magick cuts is a frame
      // Every frame in one page and one screenshot: one Chrome launch, not one a frame.
      // The CSP lets only our script run: the SVG's own scripts, handlers and fetches are blocked.
      const nonce = hash(`${base}${await $.clock.now()}`)
      const page = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'nonce-${nonce}'">` +
        `<style>html,body{margin:0;background:transparent}body{display:flex;flex-wrap:wrap;width:${cols * w}px}body>div{width:${w}px;height:${h}px;overflow:hidden}body>div>svg{width:${w}px;height:${h}px;display:block}</style>` +
        `<div>${svg}</div>`.repeat(n) +
        `<script nonce="${nonce}">document.querySelectorAll('body>div>svg').forEach((s,i)=>{const t=i*${loop / n};s.pauseAnimations();s.setCurrentTime(t/1000);s.getAnimations({subtree:true}).forEach(a=>{a.pause();a.currentTime=t})})</script>`
      await $.fs.write(`${base}.html`, page)
      const shot = await $.process.run([bin, '--headless', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000', `--user-data-dir=${base}.chrome`,
        `--window-size=${cols * w},${(n / cols) * h}`, `--screenshot=${base}.sheet.png`, `file://${base}.html`], { timeoutMs: 60_000 })
      const cut = shot.exitCode === 0 && (await $.process.run(['magick', `${base}.sheet.png`, '-crop', `${w}x${h}`, '+repage', `${base}-%03d.png`], { timeoutMs: 30_000 }))
      await $.process.run(['rm', '-rf', `${base}.html`, `${base}.chrome`, `${base}.sheet.png`])
      if (!cut || cut.exitCode !== 0) return null
      delays = Array.from({ length: n }, () => loop / n)
    }
    const frames = delays.map((ms, i) => ({ file: `${base}-${String(i).padStart(3, '0')}.png`, ms }))
    return { ...(await pngFile($, frames[0]!.file)), ...size, frames }
  } catch {
    return null // no magick, no Chrome, or a file they choke on: the still shows instead
  }
}

/** sips (macOS) turns JPEG, GIF, WebP, AVIF and SVG into PNG; an SVG at its own size, which is all sips draws it at. */
async function toPng($: EngineInterface, from: string, to: string) {
  // shortcut: sips is macOS only; elsewhere only PNG files show. Add ImageMagick when that matters.
  const run = await $.process.run(['sips', '-s', 'format', 'png', from, '--out', to], { timeoutMs: 30_000 })
  if (run.exitCode !== 0) throw new Error(run.stderr.trim().split('\n').pop() || 'could not convert to PNG')
}

let queue: Promise<void> = Promise.resolve()

/** The Images playing now, by `requestId key`. */
const playing = new Set<string>()

/** Swaps a drawn Image through its frames, each after its delay, until a blit is refused (it unmounted). */
function play($: EngineInterface, requestId: string, key: string, frames: { file: string; ms: number }[]) {
  const id = `${requestId} ${key}`
  if (playing.has(id)) return
  playing.add(id)
  let i = 0
  let shown = false
  let misses = 0
  const step = () => $.clock.after(frames[i]!.ms, async () => {
    i = (i + 1) % frames.length
    const r = await $.ui.blit({ requestId, key, source: { file: frames[i]!.file, format: 'png' } }).catch(() => ({ deny: 'failed' }))
    // Refusals before the first take are the Image not mounted yet; after one, it is gone.
    if (!r.deny) shown = true
    else if (shown || ++misses > 20) return void playing.delete(id)
    step()
  })
  step()
}

/** Prepares one target's PNG once; the result lands in `shots` and redraws the rows that show it. */
function prepare($: EngineInterface, target: string) {
  const key = hash(target)
  return (queue = queue.then(async () => {
    if ((await read($, shots))[key]) return
    let shot: Shot
    try {
      shot = isWeb(target) ? await fromWeb($, target, key) : await fromDisk($, target, key)
    } catch (err) {
      shot = { error: err instanceof Error ? err.message : String(err) }
    }
    await update($, shots, all => ({ ...all, [key]: shot }))
  }))
}

async function fromDisk($: EngineInterface, target: string, key: string): Promise<Shot> {
  const path = await localPath($, target)
  const stat = await $.fs.stat(path).catch(() => null)
  if (!stat || stat.kind !== 'file') return { missing: true }
  if (stat.size > MAX_BYTES) return { error: `larger than ${MAX_BYTES / 1024 / 1024} MB` }
  const size = await readSize($, path)
  if (size) return { file: path, ...size, generation: Math.round(stat.mtimeMs), isTemp: false }
  const base = `${await folder($)}/${await $.session.id()}-${key}`
  await $.process.run(['mkdir', '-p', await folder($)])
  await toPng($, path, `${base}.png`)
  return (await animate($, path, base, /\.svg$/i.test(path))) ?? pngFile($, `${base}.png`)
}

async function fromWeb($: EngineInterface, url: string, key: string): Promise<Shot> {
  const dir = await folder($)
  const base = `${dir}/${await $.session.id()}-${key}`
  await $.process.run(['mkdir', '-p', dir])
  // $.http.fetch answers text only, so curl: no cookies, a size and time limit, redirects followed.
  const run = await $.process.run(['curl', '-sSfL', '--proto', '=http,https', '--max-filesize', String(MAX_BYTES), '--max-time', '20', '-o', `${base}.download`, '-w', '%{content_type}', url], { timeoutMs: 30_000 })
  if (run.exitCode !== 0) throw new Error(run.stderr.trim().split('\n').pop() || `curl exited ${run.exitCode}`)
  const type = run.stdout.trim().toLowerCase()
  if (type && !type.startsWith('image/')) throw new Error(`not an image (${type.split(';')[0]})`)
  if (await readSize($, `${base}.download`)) {
    await $.process.run(['mv', '-f', `${base}.download`, `${base}.png`])
  } else {
    await toPng($, `${base}.download`, `${base}.png`)
    const moving = await animate($, `${base}.download`, base, type.includes('svg') || /\.svg(?:\?|$)/i.test(url))
    await $.process.run(['rm', '-f', `${base}.download`])
    if (moving) return moving
  }
  return pngFile($, `${base}.png`)
}

async function pngFile($: EngineInterface, file: string): Promise<Shot> {
  const size = await readSize($, file)
  if (!size) throw new Error('not a PNG after converting')
  return { file, ...size, generation: Date.now(), isTemp: true }
}

/** Puts a PNG on the clipboard of the machine Claude Code runs on: osascript on macOS, else wl-copy or xclip; the toast says how it went. */
async function copyImage($: EngineInterface, png: string) {
  // The path goes in as an argument, never into the script's text.
  const mac = ['osascript', '-e', 'on run argv', '-e', 'set the clipboard to (read (POSIX file (item 1 of argv)) as «class PNGf»)', '-e', 'end run', png]
  const linux = ['sh', '-c', 'wl-copy --type image/png < "$1" 2>/dev/null || xclip -selection clipboard -t image/png -i "$1"', 'sh', png]
  const run = await $.process.run(mac).catch(() => $.process.run(linux)).catch((err: unknown) => ({ exitCode: 1, stderr: String(err) }))
  $.ui.toast(run.exitCode === 0 ? 'Image copied' : `Couldn't copy the image: ${run.stderr.trim().split('\n').pop() || `exit ${run.exitCode}`}`)
}

export const register: Register = (on, options) => {
  const web = String(options.web ?? 'ask')
  const maxRows = Math.max(2, Number(options.maxRows) || 20)
  const maxImages = Math.max(1, Number(options.maxImages) || 4)
  const hideRepl = options.replReads === 'show button'

  on('session.end', async ($, e, next) => {
    const temp = Object.values(await read($, shots)).flatMap(s => ('file' in s && s.isTemp ? [s.file, ...(s.frames ?? []).map(f => f.file)] : []))
    if (temp.length) await $.process.run(['rm', '-f', ...temp]).catch(() => undefined)
    return next(e)
  })

  // A subagent's Read has no thumbnail in this transcript, and one inside a REPL script often gets none (the setting can hide those anyway).
  on('tool.call', { tool: 'Read' }, async ($, e, next) => {
    const r = await next(e)
    // A REPL script's call ids start with `repl_`, or `toolu_cc_` under `claude -p`; both prefixes are undocumented.
    if (!e.agentId && (hideRepl || !/^(?:repl|toolu_cc)_/.test(e.tool_use_id)) && !r.deny && !r.isError && r.result?.type === 'image') {
      const path = await localPath($, e.file_path)
      await update($, seen, all => ({ ...all, [path]: true as const }), { lasts: 'transcript' })
    }
    return r
  })

  on('ui.message', async ($, e, next) => {
    const id = `${e.requestId} ${e.element}`
    await update($, large, all => ({ ...all, [id]: !all[id] }))
    return next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    // Only the terminal has Image.
    if (e.surface !== 'terminal') return next(e)
    const spots = imageSpots(e.props.text)
    const targets = [...spots.keys()].filter(t => web !== 'local only' || !isWeb(t))
    if (!targets.length) return next(e)
    const { Box, Text, Button, Image, Link, Client } = $.ui.resolve(e)
    const [have, ok, big, known, open] = await Promise.all([read($, shots), read($, allowed), read($, large), read($, seen), read($, shown)])
    const cols = Math.max(10, (e.viewport?.columns ?? 80) - 4)
    // Each image is drawn after the paragraph that names it: drawn, by where that paragraph ends.
    const drawn = new Map<number, RenderChildren[]>()
    let count = 0
    const showRows = new Set<RenderChildren>()
    for (const target of targets) {
      if (count >= maxImages) break
      const at = paragraphEnd(e.props.text, spots.get(target)!)
      const list = drawn.get(at) ?? []
      drawn.set(at, list)
      const push = (el: RenderChildren) => (list.push(el), count++)
      const key = hash(target)
      const shot = have[key]
      if (shot && 'missing' in shot) continue
      const label = <Text dimColor>{target}</Text>
      if (!shot && isWeb(target) && web === 'ask' && !ok[key]) {
        push(
          <Box flexDirection="column">
            {label}
            <Button
              key={`load-${key}`}
              label={`Load image from ${target.replace(/^https?:\/\/([^/]+).*$/i, '$1')}`}
              onPress={async () => {
                await update($, allowed, all => ({ ...all, [key]: true as const }))
                void prepare($, target)
              }}
            />
          </Box>,
        )
        continue
      }
      if (!shot) {
        void prepare($, target)
        // A local path waits silently: most turn out to be files, and one that isn't draws nothing.
        if (isWeb(target)) push(<Box flexDirection="column">{label}<Text dimColor>Loading image…</Text></Box>)
        continue
      }
      if ('error' in shot) {
        push(<Box flexDirection="column">{label}<Text dimColor>{`No preview: ${shot.error}`}</Text></Box>)
        continue
      }
      const where = isWeb(target) ? target : await localPath($, target)
      const id = `${e.requestId} ${key}`
      // The built-in thumbnail is a still, so an animation always draws.
      const hidable = known[where] && !shot.frames
      // A collapsed row names its file inside the button. The paragraph names it just above: only several images there need telling apart.
      let rowName = ''
      if (hidable && !open[id]) {
        const peers = targets.filter(t => !('missing' in (have[hash(t)] ?? {})) && paragraphEnd(e.props.text, spots.get(t)!) === at)
        if (peers.length > 1) rowName = peers.some(t => t !== target && fileName(t) === fileName(target)) ? target : fileName(target)
      }
      const toggle = hidable && (
        <Button key={`show-${key}`} label={open[id] ? 'hide' : 'show'} plain dimColor onPress={() => update($, shown, all => ({ ...all, [id]: !all[id] }))}>
          <Text color="suggestion">{open[id] ? '▾' : '▸'}</Text>{open[id] ? ' hide' : ' show'}{rowName && ' '}{rowName && <Text dimColor>{rowName}</Text>}
        </Button>
      )
      if (toggle && !open[id]) {
        // The list has a blank line between items: a row right under another row takes it back.
        const row = <Box marginTop={showRows.has(list.at(-1)!) ? -1 : 0}>{toggle}</Box>
        showRows.add(row)
        push(row)
        continue
      }
      const { columns, rows } = big[`${e.requestId} click-${key}`]
        ? cells(shot.width, shot.height, cols, Math.min(255, Math.max(maxRows, e.viewport?.rows ?? 0)), 0)
        : cells(shot.width, shot.height, cols, maxRows)
      // The original, not shot.file: a converted or downloaded PNG is deleted when the session ends.
      if (shot.frames) play($, e.requestId, `img-${key}`, shot.frames)
      push(
        <Box flexDirection="column">
          <Image key={`img-${key}`} source={{ file: shot.file, format: 'png', generation: shot.generation }} columns={columns} rows={rows} alt={`Image: ${target} (the terminal can't show images here)`} />
          {/* An Image takes no press, so a see-through Client over it takes the click. Not position="absolute": that slides onto what is below once the picture's top scrolls away. */}
          <Box marginTop={-rows}>
            <Client key={`click-${key}`} module="./click.tsx" width={columns} height={rows} />
          </Box>
          <Box gap={2}>
          {/* The icon is a hyperlink to the original, so Rex's Quick Look previews it; the word is the button. */}
          <Box>
          <Link href={isWeb(target) ? target : `file://${encodeURI(where)}`}><Text color="suggestion">↗</Text></Link>
          <Button
            key={`open-${key}`}
            label="open"
            plain
            dimColor
            onPress={async () => {
              // macOS's open, else Linux's xdg-open: a file in the image viewer, a URL in the browser.
              const run = await $.process.run(['open', where]).catch(() => $.process.run(['xdg-open', where])).catch((err: unknown) => ({ exitCode: 1, stderr: String(err) }))
              if (run.exitCode !== 0) $.ui.toast(`Couldn't open the image: ${run.stderr.trim() || `exit ${run.exitCode}`}`)
            }}
          >
            {' open'}
          </Button>
          </Box>
          <Button key={`copy-${key}`} label="copy" plain dimColor onPress={() => copyImage($, shot.file)}>
            <Text color="suggestion">⎘</Text> copy
          </Button>
          {toggle}
          </Box>
        </Box>,
      )
    }
    // The reply's text, cut after each paragraph with images; every piece drawn by the engine, so its own hooks (fences, links) still apply.
    const text = e.props.text
    const piece = async (from: number, to: number) => {
      const drawing = await next({ ...e, props: { ...e.props, text: text.slice(from, to).replace(/^\n+/, ''), isFirstOfReply: e.props.isFirstOfReply && from === 0 } })
      // A later piece has no bullet column, so it gets the reply's 2-column indent here.
      return from === 0 ? drawing : <Box paddingLeft={2}>{drawing}</Box>
    }
    const parts = []
    let from = 0
    for (const [at, list] of [...drawn].filter(d => d[1].length).sort((a, b) => a[0] - b[0])) {
      parts.push(await piece(from, at))
      parts.push(<Box flexDirection="column" paddingLeft={2} marginTop={1} gap={1}>{list}</Box>)
      from = at
    }
    if (!parts.length) return next(e)
    if (text.slice(from).trim()) parts.push(await piece(from, text.length))
    return <Box flexDirection="column">{parts}</Box>
  })
}
