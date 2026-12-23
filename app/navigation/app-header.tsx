import {
  getHeaderTitle,
  Header,
  HeaderBackButton,
  HeaderBackButtonProps,
} from "@react-navigation/elements"
import type {
  NativeStackHeaderProps,
  NativeStackNavigationOptions,
} from "@react-navigation/native-stack"
import { StackActions } from "@react-navigation/native"
import * as React from "react"
import { Platform, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

/** About as long as Android takes to slide a closed screen away. */
const RETURN_MS = 450

/**
 * Whether the screen above this one has only just closed. This screen already
 * takes taps while that one slides away, and both have their back arrow in the
 * same place, so a quick double tap would close the two of them.
 */
const useJustReturned = (navigation: NativeStackHeaderProps["navigation"]) => {
  const returnedAt = React.useRef(-Infinity)
  const covered = React.useRef(false)
  React.useEffect(() => {
    const stopBlur = navigation.addListener("blur", () => {
      covered.current = true
    })
    const stopFocus = navigation.addListener("focus", () => {
      if (covered.current) returnedAt.current = Date.now()
      covered.current = false
    })
    return () => {
      stopBlur()
      stopFocus()
    }
  }, [navigation])
  return React.useCallback(() => Date.now() - returnedAt.current < RETURN_MS, [])
}

/**
 * The header of a native stack's screens on Android.
 *
 * With its own Android header, react-native-screens 4.8 gets two sizes wrong:
 * - The screen below it is laid out taller than the room it has, by the status
 *   bar, so what sits at the bottom (Next on Send) ends under the gesture bar.
 * - A header that holds React buttons never settles: it jumps between two heights
 *   for as long as the screen is open.
 *
 * Drawn here instead, the header never reaches that code. It belongs to the
 * screen, so it still moves with the native transition. Worth another look when
 * react-native-screens is upgraded.
 */
export const AppHeader = ({
  back,
  options,
  route,
  navigation,
}: NativeStackHeaderProps) => {
  const insets = useSafeAreaInsets()
  const justReturned = useJustReturned(navigation)
  const canGoBack = back !== undefined
  const { headerLeft, headerRight, headerTitle } = options

  // Only this screen's own pop, so a second tap cannot close the one below too.
  const goBack = () => {
    if (navigation.isFocused()) {
      navigation.dispatch({ ...StackActions.pop(), source: route.key })
    }
  }

  const renderLeft = (props: HeaderBackButtonProps) => {
    if (headerLeft) return headerLeft({ tintColor: props.tintColor, canGoBack })
    if (!canGoBack || options.headerBackVisible === false) return null
    return <HeaderBackButton {...props} canGoBack onPress={goBack} />
  }

  return (
    <View testID="app-header" onStartShouldSetResponderCapture={justReturned}>
      <Header
        title={getHeaderTitle(options, route.name)}
        headerTitle={headerTitle}
        headerTitleAlign={options.headerTitleAlign}
        headerTitleStyle={options.headerTitleStyle}
        headerTintColor={options.headerTintColor}
        headerStyle={options.headerStyle}
        headerShadowVisible={options.headerShadowVisible}
        headerLeft={renderLeft}
        headerRight={
          headerRight && (({ tintColor }) => headerRight({ tintColor, canGoBack }))
        }
        // The navigator says a header is already shown above, and means this one.
        headerStatusBarHeight={insets.top}
      />
    </View>
  )
}

/** Screen options for a stack that has no header above it. */
export const appHeader: Pick<NativeStackNavigationOptions, "header"> =
  Platform.OS === "android" ? { header: (props) => <AppHeader {...props} /> } : {}
