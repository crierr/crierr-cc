export type CorrectionType = 'grammar' | 'word choice' | 'naturalness'
export type Card = {
  id: string
  before: string
  /** Minimal-edit fix; absent on a card that has only a natural rewrite. */
  after?: string
  /** The whole sentence the way a native speaker would say it; absent when it adds nothing over `after`. */
  natural?: string
  type: CorrectionType
  why: string
}

declare module 'claude-code' {
  interface PluginState {
    'english-coach': { cards: Shaped<Card[]> }
  }
}
