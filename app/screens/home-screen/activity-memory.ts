/** Whether a recent activity panel is open, kept by its owner across mounts. */
export type ActivityMemory = { open: boolean }

/**
 * Whether Home's recent activity panel is open. It starts closed each time
 * the app starts and keeps the user's choice for the rest of the run.
 */
export const homeActivityMemory: ActivityMemory = { open: false }

/** On sign out: the next person to sign in starts with the panel closed. */
export const resetHomeActivity = (): void => {
  homeActivityMemory.open = false
}
