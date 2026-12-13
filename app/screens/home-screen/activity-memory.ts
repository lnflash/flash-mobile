/** Whether a recent activity panel is open, kept by its owner across mounts. */
export type ActivityMemory = {
  open: boolean
  /** Told when the state is reset from outside, so a mounted panel follows it. */
  listeners?: Set<() => void>
}

/**
 * Whether Home's recent activity panel is open. It starts closed each time
 * the app starts and keeps the user's choice for the rest of the run.
 */
export const homeActivityMemory: ActivityMemory = { open: false, listeners: new Set() }

/** On sign out: the next person to sign in starts with the panel closed. */
export const resetHomeActivity = (): void => {
  homeActivityMemory.open = false
  homeActivityMemory.listeners?.forEach((listener) => listener())
}
