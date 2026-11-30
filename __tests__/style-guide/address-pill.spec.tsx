// The name screen's shared parts: the address pill, Save off and busy, the
// card's height, and the three new symbols.
import React from "react"
import { StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"

import {
  AddressPill,
  addressTypeSize,
} from "../../app/components/style-guide/address-pill"
import { HeroSurface } from "../../app/components/style-guide/hero-surface"
import { PillButton } from "../../app/components/style-guide/pill-button"
import { SgIcon } from "../../app/components/style-guide/sg-icon"
import { obsidian, porcelain } from "../../app/rne-theme/style-guide"

const inTheme = (mode: "light" | "dark", node: React.ReactElement) =>
  render(<ThemeProvider theme={createTheme({ mode })}>{node}</ThemeProvider>)

const styleOf = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID).props.style)

describe("AddressPill", () => {
  it("keeps full size up to the fit, then shrinks to the floor", () => {
    const fit = porcelain.nameCard.address
    expect(addressTypeSize(18, fit)).toBe(22)
    expect(addressTypeSize(24, fit)).toBe(16)
    expect(addressTypeSize(60, fit)).toBe(15)
  })

  it("shows the name and the whole host; only the name's middle may be cut", () => {
    inTheme(
      "light",
      <AddressPill name="marcia" host="test.host" placeholder="username" />,
    )
    expect(screen.getByLabelText("marcia@test.host")).toBeTruthy()
    expect(screen.getByTestId("address-name").props.ellipsizeMode).toBe("middle")
    expect(screen.getByTestId("address-host").props.numberOfLines).toBeUndefined()
    expect(screen.getByText("@test.host")).toBeTruthy()
    expect(screen.getByTestId("address-caret")).toBeTruthy()
    expect(styleOf("address-name").color).toBe(porcelain.nameCard.address.name)
  })

  it("before typing shows the quiet placeholder with the host", () => {
    inTheme("light", <AddressPill name="" host="test.host" placeholder="username" />)
    expect(screen.getByText("username")).toBeTruthy()
    expect(styleOf("address-name").color).toBe(porcelain.nameCard.address.placeholder)
    expect(screen.getByText("@test.host")).toBeTruthy()
  })

  it("an error is red and struck through, in both modes", () => {
    inTheme("dark", <AddressPill name="marcia" host="test.host" placeholder="u" error />)
    expect(styleOf("address-name").textDecorationLine).toBe("line-through")
    expect(styleOf("address-host").textDecorationLine).toBe("line-through")
    expect(styleOf("address-name").color).toBe(obsidian.nameCard.address.errorName)
    expect(screen.queryByTestId("address-caret")).toBeNull()
  })

  it("a long name shrinks the type of name and host alike", () => {
    inTheme(
      "light",
      <AddressPill name={"a".repeat(40)} host="test.host" placeholder="u" />,
    )
    expect(styleOf("address-name").fontSize).toBe(15)
    expect(styleOf("address-host").fontSize).toBe(15)
  })
})

describe("PillButton off and busy", () => {
  it("does not press when off, and says so", () => {
    const onPress = jest.fn()
    inTheme(
      "light",
      <PillButton
        variant="primary"
        label="Save"
        icon="check"
        onPress={onPress}
        disabled
        testID="b"
      />,
    )
    fireEvent.press(screen.getByTestId("b"))
    expect(onPress).not.toHaveBeenCalled()
    expect(screen.getByTestId("b").props.accessibilityState).toEqual({
      disabled: true,
      busy: false,
    })
  })

  it("shows a spinner and does not press while busy", () => {
    const onPress = jest.fn()
    inTheme(
      "dark",
      <PillButton
        variant="primary"
        label="Save"
        icon="check"
        onPress={onPress}
        loading
        testID="b"
      />,
    )
    fireEvent.press(screen.getByTestId("b"))
    expect(onPress).not.toHaveBeenCalled()
    expect(screen.getByTestId("pill-button-loading")).toBeTruthy()
  })
})

describe("HeroSurface height", () => {
  it("takes a height, and keeps the hero height when left out", () => {
    inTheme(
      "light",
      <>
        <HeroSurface height={porcelain.nameCard.height} ringColor="red" testID="a">
          {null}
        </HeroSurface>
        <HeroSurface testID="b">{null}</HeroSurface>
      </>,
    )
    expect(styleOf("a").height).toBe(200)
    expect(styleOf("b").height).toBe(porcelain.size.heroHeight)
  })
})

describe("new symbols", () => {
  for (const name of ["check", "personOff", "alert"] as const) {
    it(`draws ${name}`, () => {
      inTheme(
        "light",
        <SgIcon name={name} size={22} look={porcelain.nameCard.field.icon} />,
      )
      expect(screen.getByTestId(`sg-icon-${name}`)).toBeTruthy()
    })
  }
})
