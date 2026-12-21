// The Flash success celebration (success-celebration/BRIEF.md): one light
// haptic on the strike, none when Reduce Motion is on, and a single labelled
// image for screen readers.
import React from "react"
import { render, act } from "@testing-library/react-native"
import ReactNativeHapticFeedback from "react-native-haptic-feedback"
import { createTheme, ThemeProvider } from "@rneui/themed"

import { FlashSuccessMark } from "@app/components/success-animation/flash-success-mark"
import { STRIKE_MS } from "@app/components/success-animation/config"

jest.mock("react-native-reanimated", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("react-native-reanimated/mock"),
)
jest.mock("react-native-haptic-feedback", () => ({
  __esModule: true,
  default: { trigger: jest.fn() },
}))

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: { common: { success: () => "Success!" } } }),
}))

let mockReduceMotion: boolean | null = false
jest.mock("@app/hooks/use-reduce-motion", () => ({
  useReduceMotion: () => mockReduceMotion,
}))

const trigger = ReactNativeHapticFeedback.trigger as jest.Mock

const renderMark = (ui: React.ReactElement, mode: "light" | "dark" = "light") =>
  render(<ThemeProvider theme={createTheme({ mode })}>{ui}</ThemeProvider>)

describe("FlashSuccessMark", () => {
  beforeEach(() => {
    jest.useFakeTimers()
    trigger.mockClear()
  })
  afterEach(() => jest.useRealTimers())

  it("is one image with the given label", () => {
    mockReduceMotion = false
    const { getByTestId } = renderMark(<FlashSuccessMark accessibilityLabel="Sent" />)
    const mark = getByTestId("flash-success-mark")
    expect(mark.props.accessibilityRole).toBe("image")
    expect(mark.props.accessibilityLabel).toBe("Sent")
  })

  it("says Success! when no label is given", () => {
    mockReduceMotion = false
    const { getByTestId } = renderMark(<FlashSuccessMark />)
    expect(getByTestId("flash-success-mark").props.accessibilityLabel).toBe("Success!")
  })

  it("taps once, lightly, when the bolt strikes", () => {
    mockReduceMotion = false
    renderMark(<FlashSuccessMark />)
    act(() => {
      jest.advanceTimersByTime(STRIKE_MS - 1)
    })
    expect(trigger).not.toHaveBeenCalled()
    act(() => {
      jest.advanceTimersByTime(1)
    })
    expect(trigger).toHaveBeenCalledTimes(1)
    expect(trigger.mock.calls[0][0]).toBe("impactLight")
  })

  it("does not tap when Reduce Motion is on", () => {
    mockReduceMotion = true
    renderMark(<FlashSuccessMark />)
    act(() => {
      jest.advanceTimersByTime(2000)
    })
    expect(trigger).not.toHaveBeenCalled()
  })

  it("waits for the Reduce Motion preference before it starts", () => {
    mockReduceMotion = null
    renderMark(<FlashSuccessMark />)
    act(() => {
      jest.advanceTimersByTime(2000)
    })
    expect(trigger).not.toHaveBeenCalled()
  })

  it("draws in the dark theme too", () => {
    mockReduceMotion = false
    const { getByTestId } = renderMark(<FlashSuccessMark />, "dark")
    expect(getByTestId("flash-success-mark")).toBeTruthy()
  })

  it("stops the tap when the screen leaves first", () => {
    mockReduceMotion = false
    const { unmount } = renderMark(<FlashSuccessMark />)
    unmount()
    act(() => {
      jest.advanceTimersByTime(2000)
    })
    expect(trigger).not.toHaveBeenCalled()
  })
})
