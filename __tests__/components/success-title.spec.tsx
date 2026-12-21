// The success words in the logo's dress (success-celebration/BRIEF.md): the
// real words stay as one Text for screen readers and tests, whatever the theme.
import React from "react"
import { render } from "@testing-library/react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"

import { SuccessTitle } from "@app/components/success-animation/success-title"

jest.mock("react-native-reanimated", () =>
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require("react-native-reanimated/mock"),
)
jest.mock("@app/hooks/use-reduce-motion", () => ({ useReduceMotion: () => false }))

const renderTitle = (ui: React.ReactElement, mode: "light" | "dark" = "light") =>
  render(<ThemeProvider theme={createTheme({ mode })}>{ui}</ThemeProvider>)

describe("SuccessTitle", () => {
  it("keeps the words as text, read as a header", () => {
    const { getByText } = renderTitle(<SuccessTitle>Payment sent</SuccessTitle>)
    expect(getByText("Payment sent").props.accessibilityRole).toBe("header")
  })

  it("can announce itself instead", () => {
    const { getByText } = renderTitle(
      <SuccessTitle accessibilityRole="alert">Done</SuccessTitle>,
      "dark",
    )
    expect(getByText("Done").props.accessibilityRole).toBe("alert")
  })
})
