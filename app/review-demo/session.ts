// In-process view selection only. No access token or login override is issued.
export type DemoEntry = "phone" | "code"
let listener: ((step: DemoEntry) => void) | undefined
export function onDemoEntry(fn: (step: DemoEntry) => void) {
  listener = fn
  return () => {
    if (listener === fn) listener = undefined
  }
}
export const enterDemo = (step: DemoEntry = "phone") => listener?.(step)
