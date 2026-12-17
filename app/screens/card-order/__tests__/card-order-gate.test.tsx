import React from "react"
import { render } from "@testing-library/react-native"

import { CardOrderRoute } from "../card-order-gate"

let mockEnabled = false
jest.mock("@app/config/feature-flags-context", () => ({
  useFeatureFlags: () => ({ cardOrderEnabled: mockEnabled }),
}))
jest.mock("../card-order-screen", () => {
  const mockReact = jest.requireActual("react")
  const { Text: MockText } = jest.requireActual("react-native")
  return {
    CardOrderScreen: () => mockReact.createElement(MockText, null, "order page"),
  }
})

const makeProps = (canGoBack: boolean) =>
  ({
    navigation: {
      canGoBack: jest.fn(() => canGoBack),
      goBack: jest.fn(),
      reset: jest.fn(),
    },
    route: { key: "CardOrder-1", name: "CardOrder", params: undefined },
  } as never as React.ComponentProps<typeof CardOrderRoute> & {
    navigation: { goBack: jest.Mock; reset: jest.Mock }
  })

describe("CardOrderRoute (S3)", () => {
  it("opens the order page when the feature is on", () => {
    mockEnabled = true
    const props = makeProps(true)
    const screen = render(<CardOrderRoute {...props} />)
    expect(screen.queryByText("order page")).not.toBeNull()
    expect(props.navigation.goBack).not.toHaveBeenCalled()
  })

  it("refuses to open when the feature is off: no page, and it leaves", () => {
    mockEnabled = false
    const props = makeProps(true)
    const screen = render(<CardOrderRoute {...props} />)
    expect(screen.queryByText("order page")).toBeNull()
    expect(props.navigation.goBack).toHaveBeenCalledTimes(1)
  })

  it("resets to Primary when it is off and there is nowhere to go back to", () => {
    mockEnabled = false
    const props = makeProps(false)
    render(<CardOrderRoute {...props} />)
    expect(props.navigation.reset).toHaveBeenCalledWith({
      index: 0,
      routes: [{ name: "Primary" }],
    })
  })
})
