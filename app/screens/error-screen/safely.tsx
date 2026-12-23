import React, { useCallback } from "react"
import ErrorBoundary from "react-native-error-boundary"

type Props = {
  /** Shown instead if the children throw. */
  fallback?: React.ReactElement | null
  children: React.ReactElement
}

/**
 * Keeps a decoration from taking the error screen down with it. Nothing catches
 * a throw from the error screen itself: the app would go blank, with no way to
 * try again.
 */
export const Safely: React.FC<Props> = ({ fallback = null, children }) => {
  const Fallback = useCallback(() => fallback, [fallback])
  return <ErrorBoundary FallbackComponent={Fallback}>{children}</ErrorBoundary>
}
