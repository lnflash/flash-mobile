import React from "react"
import { Text } from "react-native"
import { render } from "@testing-library/react-native"
import { SafeAreaProvider } from "react-native-safe-area-context"

import { RootSafeAreaProvider } from "@app/components/root-safe-area-provider"

// The window's metrics as the native module reports them at launch. No insets
// event is ever sent in these tests, as on a cold start that misses it.
jest.mock("react-native-safe-area-context", () => ({
  ...jest.requireActual("react-native-safe-area-context"),
  initialWindowMetrics: {
    frame: { x: 0, y: 0, width: 390, height: 844 },
    insets: { top: 47, left: 0, right: 0, bottom: 34 },
  },
}))

describe("RootSafeAreaProvider (ENG-935)", () => {
  it("draws its children on the first render, with no insets event", () => {
    const { getByText } = render(
      <RootSafeAreaProvider>
        <Text>home</Text>
      </RootSafeAreaProvider>,
    )
    expect(getByText("home")).toBeTruthy()
  })

  it("is needed: a provider without metrics draws nothing until an insets event", () => {
    const { queryByText } = render(
      <SafeAreaProvider>
        <Text>home</Text>
      </SafeAreaProvider>,
    )
    expect(queryByText("home")).toBeNull()
  })
})
