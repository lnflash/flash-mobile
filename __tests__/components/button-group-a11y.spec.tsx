import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render } from "@testing-library/react-native"
import { ButtonGroup } from "@app/components/button-group/button-group"
import { light, dark } from "@app/rne-theme/colors"
import { obsidian, porcelain } from "@app/rne-theme/style-guide"

describe.each(["light", "dark"] as const)("%s choices", (mode) => {
  it("presents selection once and ignores an already-selected choice", () => {
    const onPress = jest.fn()
    const theme = createTheme({ mode })
    const options = [
      { id: "a", text: "First" },
      { id: "b", text: "Second" },
    ]
    const group = (disabled: boolean) => (
      <ThemeProvider theme={theme}>
        <ButtonGroup
          selectedId="a"
          buttons={options}
          onPress={onPress}
          disabled={disabled}
        />
      </ThemeProvider>
    )
    const view = render(group(false))
    fireEvent.press(view.getByRole("button", { name: "First", selected: true }))
    expect(onPress).not.toHaveBeenCalled()
    fireEvent.press(view.getByRole("button", { name: "Second", selected: false }))
    expect(onPress).toHaveBeenCalledWith("b")
    view.rerender(group(true))
    expect(view.queryByText("Second")).toBeNull()
    fireEvent.press(view.getByRole("button", { name: "First", disabled: true }))
    expect(onPress).toHaveBeenCalledTimes(1)
    const colors = mode === "dark" ? dark : light
    const guide = mode === "dark" ? obsidian : porcelain
    expect(colors.background).toBe(guide.color.page)
    expect(colors.placeholder).toBe(guide.color.textMuted)
  })
})
