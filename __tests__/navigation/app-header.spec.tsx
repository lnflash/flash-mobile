import { readFileSync } from "fs"
import path from "path"
import * as React from "react"
import { StyleSheet, Text } from "react-native"
import { fireEvent, render, waitFor } from "@testing-library/react-native"
import type {
  NativeStackHeaderProps,
  NativeStackNavigationOptions,
} from "@react-navigation/native-stack"

import { AppHeader } from "@app/navigation/app-header"

jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  useSafeAreaInsets: () => ({ top: 40, bottom: 0, left: 0, right: 0 }),
  useSafeAreaFrame: () => ({ x: 0, y: 0, width: 400, height: 800 }),
}))

const root = path.join(__dirname, "../..")
const load = (os: "android" | "ios"): NativeStackNavigationOptions => {
  let options = {}
  jest.isolateModules(() => {
    // A fresh copy of the module reads the platform as it loads.
    jest.requireActual("react-native").Platform.OS = os
    options = jest.requireActual("@app/navigation/app-header").appHeader
  })
  return options
}

const props = (options: object, back?: { title: string }, focused = true) => {
  const dispatch = jest.fn()
  const listeners: Record<string, () => void> = {}
  const addListener = (event: string, listener: () => void) => {
    listeners[event] = listener
    return () => delete listeners[event]
  }
  return {
    dispatch,
    listeners,
    header: {
      back,
      options,
      route: { key: "k", name: "CardOrder" },
      navigation: { dispatch, addListener, isFocused: () => focused },
    } as unknown as NativeStackHeaderProps,
  }
}

it("replaces the system's header on Android only", () => {
  expect(load("ios")).toEqual({})
  expect(load("android").header).toBeDefined()
})

it("draws the title, the screen's button and a working back button", async () => {
  const { header: p, dispatch } = props(
    { title: "eCash Card", headerRight: () => <Text>My orders</Text> },
    { title: "Settings" },
  )
  const view = render(<AppHeader {...p} />)
  view.getByText("eCash Card")
  view.getByText("My orders")
  fireEvent.press(view.getByRole("button"))
  await waitFor(() =>
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "POP", source: "k" }),
    ),
  )
})

it("ignores a second tap once the screen is closing", async () => {
  const { header: p, dispatch } = props(
    { title: "eCash Card" },
    { title: "Settings" },
    false,
  )
  const view = render(<AppHeader {...p} />)
  fireEvent.press(view.getByRole("button"))
  await new Promise((resolve) => {
    setTimeout(resolve, 50)
  })
  expect(dispatch).not.toHaveBeenCalled()
})

it("uses the screen's own back button in place of the default", () => {
  const { header: p } = props(
    { title: "eCash Card", headerLeft: () => <Text>own back</Text> },
    { title: "Settings" },
  )
  const view = render(<AppHeader {...p} />)
  view.getByText("own back")
  expect(view.queryByRole("button")).toBeNull()
})

it("takes no taps while the screen above it slides away", () => {
  const now = jest.spyOn(Date, "now").mockReturnValue(1000)
  const { header: p, listeners } = props({ title: "Settings" }, { title: "Home" })
  const view = render(<AppHeader {...p} />)
  const swallowsTap = () =>
    view.getByTestId("app-header").props.onStartShouldSetResponderCapture()

  // Just opened: its own back arrow works at once.
  listeners.focus()
  expect(swallowsTap()).toBe(false)

  listeners.blur()
  listeners.focus()
  now.mockReturnValue(1300)
  expect(swallowsTap()).toBe(true)
  now.mockReturnValue(1500)
  expect(swallowsTap()).toBe(false)
  now.mockRestore()
})

it("leaves room for the status bar", () => {
  const view = render(<AppHeader {...props({ title: "eCash Card" }).header} />)
  const heights = view.UNSAFE_root.findAll((node) => typeof node.type === "string").map(
    (node) => StyleSheet.flatten(node.props.style)?.height,
  )
  expect(heights).toContain(40)
})

it("every stack that can show a header uses it", () => {
  const source = readFileSync(
    path.join(root, "app/navigation/root-navigator.tsx"),
    "utf8",
  )
  const appearance = source.slice(
    source.indexOf("const useStackAppearance"),
    source.indexOf("const RootNavigator"),
  )
  expect(appearance).toContain("...appHeader,")
  // The rest of the options come from it, or the stack never shows a header.
  const stacks = source.match(/<(RootNavigator|Stack\w+)\.Navigator[^]*?\n?\s*>\n/g) ?? []
  expect(stacks).toHaveLength(4)
  stacks.forEach((stack) =>
    expect(stack).toMatch(
      /\.\.\.stackAppearance|screenOptions={appearance}|screenOptions={{ headerShown: false }}/,
    ),
  )
})
