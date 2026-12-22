/**
 * Wait for `work`, but no longer than `ms`. Answers its value, or undefined
 * when it failed or is still going by then. Never rejects. Work that is still
 * going is not cancelled.
 */
export const settleWithin = async <T>(
  work: () => Promise<T>,
  ms: number,
): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeUp = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms)
  })
  try {
    return await Promise.race([work(), timeUp])
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
}
