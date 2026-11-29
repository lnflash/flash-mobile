import React from "react"
import { StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render, fireEvent } from "@testing-library/react-native"

import { PrimaryBtn, IconBtn } from "@app/components/buttons"

const customBackground = "maroon"
const customText = "white"
const callerStyles = StyleSheet.create({
  button: { marginTop: 12, backgroundColor: customBackground },
  label: { color: customText },
})

for (const mode of ["light", "dark"] as const) {
  it(`keeps ${mode} button labels and caller layout, including while loading`, () => {
    const theme = createTheme({ mode })
    const onPress = jest.fn()
    const viewOf = (loading: boolean, disabled = false) => (
      <ThemeProvider theme={theme}>
        <PrimaryBtn
          label="Continue"
          testID="request"
          onPress={onPress}
          loading={loading}
          disabled={disabled}
          btnStyle={callerStyles.button}
          txtStyle={callerStyles.label}
        />
        <IconBtn icon="qr" label="Scan" onPress={onPress} />
      </ThemeProvider>
    )
    const view = render(viewOf(false))
    expect(StyleSheet.flatten(view.getByTestId("request").props.style)).toMatchObject({
      marginTop: 12,
      backgroundColor: "maroon",
    })
    expect(view.getByText("Continue")).toHaveStyle({ color: "white" })
    fireEvent.press(view.getByRole("button", { name: "Scan" }))
    fireEvent.press(view.getByRole("button", { name: "Continue" }))
    expect(onPress).toHaveBeenCalledTimes(2)
    view.rerender(viewOf(true))
    fireEvent.press(
      view.getByRole("button", { name: "Continue", busy: true, disabled: true }),
    )
    view.rerender(viewOf(false, true))
    fireEvent.press(view.getByRole("button", { name: "Continue", disabled: true }))
    expect(onPress).toHaveBeenCalledTimes(2)
  })
}
