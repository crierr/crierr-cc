import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CacheWindow } from '../types'

// In $.state so a reload (e.g. switching mode in /config) keeps the window.
const cacheWindow = atom({ plugin: 'cache-timer', key: 'window' } as const, null)
const expired = atom({ plugin: 'cache-timer', key: 'expired' } as const, false)

type Cfg = { mode: string; ttlMs: number; maxPings: number }

const LEAD_MS = 60_000

let pinging = false

async function ping($: EngineInterface, w: CacheWindow) {
  pinging = true
  // A real request that landed meanwhile started a new window, which wins over this ping.
  const settle = (next: CacheWindow) => update($, cacheWindow, cur => (cur?.lastAt === w.lastAt ? next : cur))
  try {
    const r = await $.model.fork({ prompt: 'Reply with only: ok' })
    if (!r.isAnswered) throw new Error(r.reason)
    // The fork re-read the cached prefix, so the entry's TTL restarted.
    const now = await $.clock.now()
    await settle({ lastAt: now, pings: w.pings + 1 })
  } catch (err) {
    // One attempt per window: no retry until a real request.
    await settle({ ...w, failed: true })
    $.ui.toast(`keepwarm failed (${err instanceof Error ? err.message : err})`)
  } finally {
    pinging = false
  }
}

async function tick($: EngineInterface, cfg: Cfg) {
  const w = await read($, cacheWindow)
  if (w === null) return
  const left = w.lastAt + cfg.ttlMs - (await $.clock.now())
  // Written only on a change, so the band doesn't redraw every second.
  const isExpired = left <= 0
  if (isExpired !== (await read($, expired))) await update($, expired, () => isExpired)
  if (cfg.mode === 'keepwarm' && !isExpired && left <= LEAD_MS && w.pings < cfg.maxPings && !w.failed && !pinging) await ping($, w)
}

export const register: Register = (on, options) => {
  const cfg: Cfg = {
    mode: String(options.mode ?? 'default'),
    ttlMs: Number(options.ttlSeconds ?? 300) * 1000,
    maxPings: Number(options.maxKeepwarmPings ?? 6),
  }

  on('session.start', ($, e, next) => {
    $.ui.status(undefined) // clears the status line an earlier version pinned
    $.clock.every(1000, () => void tick($, cfg))
    return next(e)
  })

  // Every main-thread model request reads/writes the cache and restarts its TTL.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      const now = await $.clock.now()
      await update($, cacheWindow, () => ({ lastAt: now, pings: 0 }))
      await update($, expired, () => false)
    }
    return yield* next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!(await read($, expired)) || e.props.hasSurvey) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    // What other hooks draw beneath goes under the line; nothing beneath takes no row.
    return (
      <Box flexDirection="column">
        <Text color="error">cache expired</Text>
        {await next(e)}
      </Box>
    )
  })

  on('session.end', async ($, e, next) => {
    await update($, cacheWindow, () => null)
    await update($, expired, () => false)
    return next(e)
  })
}
