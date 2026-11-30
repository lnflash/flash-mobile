import React from "react"
import { AccessibilityInfo } from "react-native"

/** Null means the native preference has not arrived yet. */
export function useReduceMotion() {
  const [reduceMotion, setReduceMotion] = React.useState<boolean | null>(null)

  React.useEffect(() => {
    let current = true
    let receivedEvent = false
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      receivedEvent = true
      setReduceMotion(enabled)
    })
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (current && !receivedEvent) setReduceMotion(enabled)
      })
      .catch(() => {})
    return () => {
      current = false
      sub.remove()
    }
  }, [])

  return reduceMotion
}
