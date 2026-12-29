// failed: a keepwarm ping failed, so this window gets no further one.
export type CacheWindow = { lastAt: number; pings: number; failed?: boolean }

declare module 'claude-code' {
  interface PluginState {
    // window: null until the first request; expired: whether the band shows.
    'cache-timer': {
      window: CacheWindow | null
      expired: boolean
    }
  }
}
