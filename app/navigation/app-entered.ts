/**
 * Whether this launch has got past the start-up gate: the PIN or biometric
 * screen, or straight through for someone with neither.
 *
 * Work nobody can see from the lock screen waits for it. Checking the first
 * relay message alone blocks the app for almost half a second, which landed in
 * the middle of someone typing their PIN.
 *
 * Kept outside React because the providers that wait sit above the navigator,
 * and stays true once set: a later lock does not undo it.
 */
let entered = false
const waiting = new Set<() => void>()

export const hasEnteredApp = () => entered

export const markAppEntered = () => {
  if (entered) return
  entered = true
  const listeners = Array.from(waiting)
  waiting.clear()
  listeners.forEach((listener) => listener())
}

/** Calls back once, on entry. Returns a function that stops waiting. */
export const onAppEntered = (listener: () => void) => {
  if (!entered) waiting.add(listener)
  return () => {
    waiting.delete(listener)
  }
}
