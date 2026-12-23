import { useCallback, useRef } from "react"

/**
 * One function identity for the component's whole life, which always calls the
 * latest render's `fn`. For functions a context provider hands out: they can
 * read current state without giving every reader a new value to redraw for.
 *
 * Not for a function called while rendering: a component that only gets this
 * one is not redrawn when what the function answers changes.
 */
export const useStableCallback = <Args extends unknown[], Result>(
  fn: (...args: Args) => Result,
): ((...args: Args) => Result) => {
  const latest = useRef(fn)
  latest.current = fn
  return useCallback((...args: Args) => latest.current(...args), [])
}
