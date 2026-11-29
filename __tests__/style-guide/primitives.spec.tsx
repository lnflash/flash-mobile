// The style guide's drawn parts: the surface's three layers, the glint, the
// line symbols, the coins and the logo, in both modes.
import React from "react"
import { StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render, screen } from "@testing-library/react-native"

import {
  BitcoinCoin,
  CashCoin,
  FlashLogo,
  Glint,
  SgIcon,
  Surface,
} from "../../app/components/style-guide"
import { obsidian, porcelain } from "../../app/rne-theme/style-guide"

const inMode = (mode: "light" | "dark", node: React.ReactElement) =>
  render(<ThemeProvider theme={createTheme({ mode })}>{node}</ThemeProvider>)

describe("Surface", () => {
  it("casts its shadows outside, clips inside, and draws its edge and highlights on top", () => {
    inMode(
      "light",
      <Surface look={porcelain.hero.surface} testID="surface">
        <></>
      </Surface>,
    )
    const outer = screen.getByTestId("surface")
    expect(StyleSheet.flatten(outer.props.style)).toMatchObject({
      borderRadius: 36,
      boxShadow: porcelain.hero.surface.shadow,
    })
    const edge = StyleSheet.flatten(
      screen.UNSAFE_getAllByProps({ pointerEvents: "none" }).slice(-1)[0].props.style,
    )
    expect(edge).toMatchObject({
      borderWidth: 1,
      borderColor: "#FFFFFF",
      boxShadow: porcelain.hero.surface.inset,
    })
  })

  it("leaves out the shadow it has none of", () => {
    inMode("dark", <Surface look={obsidian.cardPill.surface} testID="surface" />)
    expect(StyleSheet.flatten(screen.getByTestId("surface").props.style).boxShadow).toBe(
      undefined,
    )
  })
})

describe("the drawn parts", () => {
  it("render in both modes", () => {
    ;(["light", "dark"] as const).forEach((mode) => {
      const sg = mode === "light" ? porcelain : obsidian
      const view = inMode(
        mode,
        <>
          <Glint size={15} look={sg.hero.glint} testID="glint" />
          <SgIcon name="send" size={28} look={sg.primaryButton.icon} />
          <CashCoin size={36} testID="cash-coin" />
          <BitcoinCoin size={32} testID="bitcoin-coin" />
          <FlashLogo />
        </>,
      )
      expect(screen.getByTestId("glint")).toBeTruthy()
      expect(screen.getByTestId("sg-icon-send")).toBeTruthy()
      expect(screen.getByTestId("cash-coin")).toBeTruthy()
      expect(screen.getByTestId("bitcoin-coin")).toBeTruthy()
      expect(screen.getByLabelText("Flash")).toBeTruthy()
      view.unmount()
    })
  })

  it("draw the logo as Bevel on Porcelain and Lit from within on Obsidian", () => {
    const light = inMode("light", <FlashLogo />)
    expect(screen.getByTestId("flash-logo-bevel")).toBeTruthy()
    light.unmount()
    inMode("dark", <FlashLogo />)
    expect(screen.getByTestId("flash-logo-lit")).toBeTruthy()
  })

  it("hide the glint, the symbols and the coins from screen readers", () => {
    inMode(
      "light",
      <>
        <Glint size={10} look={porcelain.cardPill.glint} testID="glint" />
        <SgIcon name="clock" size={22} look={porcelain.list.headerIcon} />
        <CashCoin size={36} testID="cash-coin" />
      </>,
    )
    ;["glint", "sg-icon-clock", "cash-coin"].forEach((id) => {
      expect(screen.getByTestId(id).props.importantForAccessibility).toBe(
        "no-hide-descendants",
      )
    })
  })
})
