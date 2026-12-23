import * as React from "react"
import { Platform, StyleSheet, View } from "react-native"

/** About as long as Android takes to slide a closed screen away. */
const RETURN_MS = 450

/**
 * For a native stack: no taps while a closed screen slides away.
 *
 * On Android the screen below already takes taps by then. Its back arrow is often
 * in the same place as the one just pressed, so a quick double tap would close
 * two screens, or press a button of the screen below. Give `screenListeners` to
 * the navigator and put it inside `ReturnGuard`, with `isReturning`.
 */
export const useReturnGuard = () => {
  const closedAt = React.useRef(-Infinity)
  return React.useMemo(
    () => ({
      screenListeners: {
        beforeRemove: () => {
          closedAt.current = performance.now()
        },
      },
      isReturning: () =>
        Platform.OS === "android" && performance.now() - closedAt.current < RETURN_MS,
    }),
    [],
  )
}

export const ReturnGuard: React.FC<
  React.PropsWithChildren<{ isReturning: () => boolean }>
> = ({ isReturning, children }) => (
  <View
    testID="return-guard"
    style={styles.fill}
    onStartShouldSetResponderCapture={isReturning}
  >
    {children}
  </View>
)

const styles = StyleSheet.create({ fill: { flex: 1 } })
