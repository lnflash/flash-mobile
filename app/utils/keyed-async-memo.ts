/**
 * Shares one answer between callers that ask for the same thing within a short
 * time, so a request can be started before its answer is needed.
 *
 * An answer is kept for `keepMs`, counted from when the request was SENT: what
 * a caller is handed is never older than that. An answer that failed, or that
 * `isUsable` refuses, is not kept, so the next caller asks again.
 */
export const createKeyedAsyncMemo = <T>({
  keepMs,
  isUsable = () => true,
}: {
  keepMs: number
  isUsable?: (answer: T) => boolean
}) => {
  const entries = new Map<string, { sentAt: number; answer: Promise<T> }>()

  return (key: string, ask: () => Promise<T>): Promise<T> => {
    const now = Date.now()
    const kept = entries.get(key)
    // A clock set back makes the age negative: treat that as too old.
    if (kept && now >= kept.sentAt && now - kept.sentAt < keepMs) return kept.answer

    const entry = { sentAt: now, answer: ask() }
    entries.set(key, entry)
    // Only this entry: a later request may have taken its place already.
    const forget = () => {
      if (entries.get(key) === entry) entries.delete(key)
    }
    entry.answer.then((answer) => {
      if (!isUsable(answer)) forget()
    }, forget)
    return entry.answer
  }
}
