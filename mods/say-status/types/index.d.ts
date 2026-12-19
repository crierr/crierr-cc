declare module 'claude-code' {
  interface PluginState {
    // speaking: whether this session speaks; it also decides whether the band shows.
    'say-status': { speaking: boolean }
  }
}
