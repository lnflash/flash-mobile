/**
 * The backup check asks for a few words of the recovery phrase by position,
 * not for all of them in order: enough to show the phrase was written down,
 * in far fewer taps.
 */

/** How many words the check asks for. */
export const WORDS_TO_CHECK = 4

/**
 * `count` different positions (0-based) out of `total`, in rising order so the
 * user reads down their written list once. All of them when the phrase is
 * shorter than `count`.
 */
export const pickPositions = (
  total: number,
  count: number = WORDS_TO_CHECK,
  random: () => number = Math.random,
): number[] => {
  const left = Array.from({ length: Math.max(0, total) }, (_, index) => index)
  const picked: number[] = []
  while (picked.length < count && left.length > 0) {
    const at = Math.min(left.length - 1, Math.floor(random() * left.length))
    picked.push(left.splice(at, 1)[0])
  }
  return picked.sort((a, b) => a - b)
}

/**
 * Whether `word` is the phrase's word at `position`. Compared as text: a
 * phrase may hold the same word twice, and either copy is the right answer.
 */
export const isWordAt = (phrase: string[], position: number, word: string): boolean =>
  position >= 0 && position < phrase.length && phrase[position] === word

/** The words in a new random order (Fisher-Yates), the input left as it was. */
export const shuffled = <T>(items: T[], random: () => number = Math.random): T[] => {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
