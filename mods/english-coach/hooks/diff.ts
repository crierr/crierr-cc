export type Piece = { text: string; isChanged: boolean }

// Word-level LCS diff: the words of `from` that `to` does not keep are changed.
export function changedWords(from: string, to: string): Piece[] {
  const a = from.split(/\s+/).filter(Boolean)
  const b = to.split(/\s+/).filter(Boolean)
  const w = b.length + 1
  const lcs = new Array<number>((a.length + 1) * w).fill(0)
  const at = (i: number, j: number) => lcs[i * w + j] ?? 0
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i * w + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
  const kept = new Set<number>()
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) kept.add(i++), j++
    else if (at(i + 1, j) >= at(i, j + 1)) i++
    else j++
  }
  return a.map((text, i) => ({ text, isChanged: !kept.has(i) }))
}
