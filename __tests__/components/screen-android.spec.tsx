// Android half of the Screen safe-area spec (ENG-605). `isIos` is evaluated
// once when app/utils/helper loads, so the Android branch needs the helper
// mocked before Screen is imported; jest hoists this mock above the imports.
// Runs the real react-native-safe-area-context module so it also pins that
// the wrapper is the context library's native SafeAreaView, not the core
// (iOS-only, deprecated) one.
import * as React from "react"
import { KeyboardAvoidingView, StyleSheet, Text } from "react-native"
import { render } from "@testing-library/react-native"
import { NavigationContainer } from "@react-navigation/native"
import { createStackNavigator } from "@react-navigation/stack"
import { createTheme, ThemeProvider } from "@rneui/themed"

import { styleGuideFor } from "@app/rne-theme/style-guide"
import { Screen } from "@app/components/screen"

jest.mock("@app/utils/helper", () => ({
  ...jest.requireActual("@app/utils/helper"),
  isIos: false,
}))

jest.unmock("@app/components/screen/keyboard-spacer")
jest.mock("@app/hooks/use-keyboard-padding", () => ({
  Animated: { View: jest.requireActual("react-native").View },
  useKeyboardPaddingStyle: () => ({ paddingBottom: 0 }),
}))

const Stack = createStackNavigator()

const renderScreen = (
  props: React.ComponentProps<typeof Screen> = {},
  mode: "light" | "dark" = "light",
) =>
  render(
    <ThemeProvider theme={createTheme({ mode })}>
      <Screen {...props}>
        <Text>child</Text>
      </Screen>
    </ThemeProvider>,
  )

describe("Screen on Android", () => {
  it("gives KeyboardAvoidingView no behavior, so it cannot stack on the bottom inset", () => {
    const screen = renderScreen()

    expect(screen.UNSAFE_getByType(KeyboardAvoidingView).props.behavior).toBeUndefined()
  })

  it("wraps content in the safe-area-context SafeAreaView (native RNCSafeAreaView)", () => {
    const { toJSON } = renderScreen()

    const tree = JSON.stringify(toJSON())
    expect(tree).toContain("RNCSafeAreaView")
  })

  it("does not render the safe-area wrapper when `unsafe`", () => {
    const { toJSON } = renderScreen({ unsafe: true })

    expect(JSON.stringify(toJSON())).not.toContain("RNCSafeAreaView")
  })

  for (const preset of ["fixed", "scroll"] as const) {
    it(`shrinks a ${preset} screen by the keyboard while it is focused`, () => {
      const inNavigator = (props: React.ComponentProps<typeof Screen>) => (
        <NavigationContainer>
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            <Stack.Screen name="form">
              {() => (
                <ThemeProvider theme={createTheme({})}>
                  <Screen preset={preset} {...props} />
                </ThemeProvider>
              )}
            </Stack.Screen>
          </Stack.Navigator>
        </NavigationContainer>
      )
      const view = render(inNavigator({}))
      expect(view.getByTestId("keyboard-spacer")).toBeTruthy()

      view.unmount()
      const own = render(inNavigator({ handlesKeyboard: true }))
      expect(own.queryByTestId("keyboard-spacer")).toBeNull()
    })
  }

  it("renders outside a navigator, where the error screen lives", () => {
    expect(renderScreen().queryByTestId("keyboard-spacer")).toBeNull()
  })
})

for (const mode of ["light", "dark"] as const) {
  for (const preset of ["fixed", "scroll"] as const) {
    it(`uses the ${mode} page behind a ${preset} screen and honors an explicit override`, () => {
      const view = renderScreen({ preset }, mode)
      const outer = () =>
        StyleSheet.flatten(view.UNSAFE_getByType(KeyboardAvoidingView).props.style)
      expect(outer().backgroundColor).toBe(styleGuideFor(mode).color.page)
      view.unmount()
      const custom = renderScreen({ preset, backgroundColor: "maroon" }, mode)
      expect(
        StyleSheet.flatten(custom.UNSAFE_getByType(KeyboardAvoidingView).props.style)
          .backgroundColor,
      ).toBe("maroon")
    })
  }
}
