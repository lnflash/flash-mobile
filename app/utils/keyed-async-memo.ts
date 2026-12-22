/**
 * Shares one answer between callers that ask for the same thing within a short
 * time, so a request can be started before its answer is needed.
 *
 * An answer is kept for `keepMs`, counted from when the request was SENT: what
 * a caller is handed is never older than that. An answer that failed, or that
 * `isUsable` refuses, is not kept, so the next caller asks again. A request
 * with no answer yet is shared for at most `pendingMs`: one that the network
 * swallowed must not hold up everyone who asks after it.
 */
export const createKeyedAsyncMemo = <T>({
  keepMs,
  pendingMs = 10_000,
  isUsable = () => true,
}: {
  keepMs: number
  pendingMs?: number
  isUsable?: (answer: T) => boolean
}) => {
  const entries = new Map<
    string,
    { sentAt: number; answered: boolean; answer: Promise<T> }
  >()

  return (key: string, ask: () => Promise<T>): Promise<T> => {
    const now = Date.now()
    const kept = entries.get(key)
    if (kept) {
      const age = now - kept.sentAt
      const limit = kept.answered ? keepMs : Math.min(keepMs, pendingMs)
      // A clock set back makes the age negative: treat that as too old.
      if (age >= 0 && age < limit) return kept.answer
    }

    const entry = { sentAt: now, answered: false, answer: ask() }
    entries.set(key, entry)
    // Only this entry: a later request may have taken its place already.
    const forget = () => {
      if (entries.get(key) === entry) entries.delete(key)
    }
    entry.answer.then((answer) => {
      entry.answered = true
      if (!isUsable(answer)) forget()
    }, forget)
    return entry.answer
  }
}
