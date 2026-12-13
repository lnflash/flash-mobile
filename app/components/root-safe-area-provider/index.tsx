import React from "react"
import { initialWindowMetrics, SafeAreaProvider } from "react-native-safe-area-context"

/**
 * A SafeAreaProvider at the root of a tree. Without metrics, a provider draws
 * nothing until the native side sends its first insets event, and a cold start
 * on the iOS simulator can miss that event: the app then never leaves the
 * launch splash (ENG-935). Seeded with the window's metrics, it draws its
 * children on the first render, and later insets events still update it.
 */
export const RootSafeAreaProvider = ({ children }: { children: React.ReactNode }) => (
  <SafeAreaProvider initialMetrics={initialWindowMetrics}>{children}</SafeAreaProvider>
)
