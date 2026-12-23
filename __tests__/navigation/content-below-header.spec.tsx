import * as React from "react"
import { Platform, StyleSheet, Text } from "react-native"
import { render } from "@testing-library/react-native"
import { NavigationContainer } from "@react-navigation/native"
import {
  NativeStackNavigationOptions,
  createNativeStackNavigator,
} from "@react-navigation/native-stack"

// react-native-screens lays screens out under the navigation bar from iOS 26 on.
// Without the patch in patches/@react-navigation+native-stack+6.11.0.patch the
// native header covers the top of every page.

const Stack = createNativeStackNavigator()
const Page = () => <Text>page</Text>

const { OS, Version } = Platform
afterEach(() => {
  Platform.OS = OS
  Object.defineProperty(Platform, "Version", { value: Version, configurable: true })
})

/** The edges the page keeps clear, or undefined when nothing wraps it. */
const edgesOf = (
  os: typeof Platform.OS,
  version: string | number,
  options: NativeStackNavigationOptions = {},
) => {
  Platform.OS = os
  Object.defineProperty(Platform, "Version", { value: version, configurable: true })
  const view = render(
    <NavigationContainer>
      <Stack.Navigator screenOptions={options}>
        <Stack.Screen name="home" component={Page} />
      </Stack.Navigator>
    </NavigationContainer>,
  )
  let node = view.getByText("page").parent
  while (node && !(node.props.edges && typeof node.type === "string")) node = node.parent
  if (node) expect(StyleSheet.flatten(node.props.style)).toMatchObject({ flex: 1 })
  return node?.props.edges
}

const TOP_ONLY = { top: true, right: false, bottom: false, left: false }
const NONE = { ...TOP_ONLY, top: false }

it("keeps the page below the header from iOS 26 on", () => {
  expect(edgesOf("ios", "26.0")).toEqual(TOP_ONLY)
  expect(edgesOf("ios", "27.2.1")).toEqual(TOP_ONLY)
})

it("leaves a page without an opaque native header at the top of the screen", () => {
  expect(edgesOf("ios", "27.2.1", { headerShown: false })).toEqual(NONE)
  expect(edgesOf("ios", "27.2.1", { headerTransparent: true })).toEqual(NONE)
  expect(edgesOf("ios", "27.2.1", { header: () => <Text>own</Text> })).toEqual(NONE)
})

it("changes nothing where the system places the page itself", () => {
  expect(edgesOf("ios", "18.6")).toBeUndefined()
  expect(edgesOf("android", 36)).toBeUndefined()
})
