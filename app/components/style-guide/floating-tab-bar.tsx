import React, { useEffect, useState } from "react"
import {
  Keyboard,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native"
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { TabArtwork } from "./tab-artwork"
import { Surface } from "./surface"

/** True while the on-screen keyboard is up. */
const useKeyboardShown = () => {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow"
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide"
    const show = Keyboard.addListener(showEvent, () => setShown(true))
    const hide = Keyboard.addListener(hideEvent, () => setShown(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return shown
}

/** A tab's symbol, in the active or idle look. */
export const TabSymbol = TabArtwork

/**
 * The floating tab bar: symbols only, the current tab on a soft accent pill.
 *
 * It keeps the stock bar's contract: a route whose `tabBarStyle` has
 * `display: "none"` hides it, `tabBarHideOnKeyboard` hides it while the
 * keyboard is up, a press emits `tabPress` before it navigates, and each tab
 * is named by its `tabBarAccessibilityLabel` and found by its `tabBarTestID`.
 */
export const FloatingTabBar: React.FC<BottomTabBarProps> = ({
  state,
  descriptors,
  navigation,
  insets,
}) => {
  const sg = useStyleGuide()
  const keyboardShown = useKeyboardShown()
  const current = descriptors[state.routes[state.index].key].options
  // The navigator's routes hide the bar with a plain style object.
  const currentStyle = StyleSheet.flatten(current.tabBarStyle as StyleProp<ViewStyle>)
  if (currentStyle?.display === "none") return null
  if (current.tabBarHideOnKeyboard && keyboardShown) return null

  return (
    <View
      testID="floating-tab-bar"
      style={{
        backgroundColor: sg.color.page,
        paddingHorizontal: sg.space.lg,
        paddingBottom: Math.max(insets.bottom, sg.space.lg),
      }}
    >
      <Surface
        look={sg.tabBar.surface}
        style={{ height: sg.size.tabBarHeight }}
        contentStyle={[styles.row, { paddingHorizontal: sg.space.sm }]}
      >
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key]
          const focused = state.index === index
          const onPress = () => {
            const event = navigation.emit({
              type: "tabPress",
              target: route.key,
              canPreventDefault: true,
            })
            if (!focused && !event.defaultPrevented) {
              // Without the route's params, as in the stock bar: they still hold
              // the last "open this conversation" request, and passing them on
              // ran it again at every tap (ENG-942).
              navigation.navigate({ name: route.name, params: undefined, merge: true })
            }
          }
          const onLongPress = () =>
            navigation.emit({ type: "tabLongPress", target: route.key })
          return (
            <Pressable
              key={route.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={options.tabBarAccessibilityLabel ?? options.title}
              testID={options.tabBarTestID}
              onPress={onPress}
              onLongPress={onLongPress}
              style={styles.item}
            >
              <View
                style={[
                  styles.slot,
                  {
                    height: sg.size.tabItemHeight,
                    borderRadius: sg.size.tabItemHeight / 2,
                    marginHorizontal: sg.space.tight,
                  },
                  focused && { backgroundColor: sg.tabBar.activeFill },
                ]}
              >
                {options.tabBarIcon?.({
                  focused,
                  color: focused ? sg.tabBar.active.color : sg.tabBar.idle.color,
                  size: sg.size.icon.tab,
                })}
              </View>
            </Pressable>
          )
        })}
      </Surface>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  item: {
    flex: 1,
  },
  slot: {
    alignItems: "center",
    justifyContent: "center",
  },
})
