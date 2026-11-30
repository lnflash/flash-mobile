// The style guide's controls: pill buttons, round buttons, the two-way
// switch, the prompt pill and the card pill.
import React from "react"
import { StyleSheet, Text } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"

import {
  CardPill,
  CashCoin,
  BitcoinCoin,
  PillButton,
  PromptPill,
  RoundButton,
  TwoWaySwitch,
} from "../../app/components/style-guide"
import { porcelain } from "../../app/rne-theme/style-guide"

const inMode = (mode: "light" | "dark", node: React.ReactElement) =>
  render(<ThemeProvider theme={createTheme({ mode })}>{node}</ThemeProvider>)

describe("PillButton", () => {
  it("is a button named by its word, and presses", () => {
    const onPress = jest.fn()
    inMode(
      "light",
      <PillButton variant="primary" label="Send" icon="send" onPress={onPress} />,
    )
    fireEvent.press(screen.getByRole("button", { name: "Send" }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it("carries a glint only on the primary button, and only when asked", () => {
    const view = inMode(
      "dark",
      <PillButton variant="primary" label="Send" icon="send" onPress={jest.fn()} glint />,
    )
    expect(screen.getByTestId("pill-button-glint")).toBeTruthy()
    view.unmount()
    inMode(
      "dark",
      <PillButton
        variant="secondary"
        label="Receive"
        icon="receive"
        onPress={jest.fn()}
        glint
      />,
    )
    expect(screen.queryByTestId("pill-button-glint")).toBeNull()
  })
})

describe("RoundButton", () => {
  it("shows no words and is named for screen readers", () => {
    const onPress = jest.fn()
    inMode(
      "light",
      <RoundButton
        size="action"
        icon="more"
        accessibilityLabel="More"
        onPress={onPress}
      />,
    )
    fireEvent.press(screen.getByRole("button", { name: "More" }))
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(screen.queryByText("More")).toBeNull()
    expect(screen.getByTestId("sg-icon-more")).toBeTruthy()
  })
})

describe("TwoWaySwitch", () => {
  const options = [
    {
      key: "cash" as const,
      label: "Cash",
      renderIcon: (selected: boolean) => <CashCoin size={selected ? 36 : 32} />,
    },
    {
      key: "bitcoin" as const,
      label: "Bitcoin",
      renderIcon: (selected: boolean) => <BitcoinCoin size={selected ? 36 : 32} />,
    },
  ]

  it("is a tab list whose chosen tab is marked selected, and reports a choice", () => {
    const onChange = jest.fn()
    inMode(
      "dark",
      <TwoWaySwitch
        options={options}
        value="cash"
        onChange={onChange}
        accessibilityLabel="Wallet"
      />,
    )
    expect(screen.getByRole("tab", { name: "Cash" }).props.accessibilityState).toEqual({
      selected: true,
    })
    expect(screen.getByRole("tab", { name: "Bitcoin" }).props.accessibilityState).toEqual(
      {
        selected: false,
      },
    )
    fireEvent.press(screen.getByRole("tab", { name: "Bitcoin" }))
    expect(onChange).toHaveBeenCalledWith("bitcoin")
  })

  it("shows a single option when there is nothing to switch to", () => {
    inMode(
      "light",
      <TwoWaySwitch
        options={[options[0]]}
        value="cash"
        onChange={jest.fn()}
        accessibilityLabel="Wallet"
      />,
    )
    expect(screen.getAllByRole("tab")).toHaveLength(1)
  })

  it("keeps its track to one thumb's height, so it cannot stretch the card", () => {
    inMode(
      "light",
      <TwoWaySwitch
        options={options}
        value="cash"
        onChange={jest.fn()}
        accessibilityLabel="Wallet"
      />,
    )
    const { size } = porcelain
    const track = StyleSheet.flatten(screen.getByTestId("two-way-switch").props.style)
    expect(track.height).toBe(size.switchThumbHeight + 2 * size.switchPadding)
  })
})

describe("PromptPill", () => {
  it("opens on a press and ends in a chevron when it cannot be dismissed", () => {
    const onPress = jest.fn()
    inMode(
      "light",
      <PromptPill
        icon="shield"
        label="Back up"
        accessibilityLabel="Back up your Bitcoin wallet"
        onPress={onPress}
        testID="prompt"
      />,
    )
    fireEvent.press(screen.getByRole("button", { name: "Back up your Bitcoin wallet" }))
    expect(onPress).toHaveBeenCalledTimes(1)
    expect(screen.getByText("Back up")).toBeTruthy()
    expect(screen.getByTestId("sg-icon-chevron")).toBeTruthy()
    expect(screen.queryByTestId("prompt-dismiss")).toBeNull()
  })

  it("ends in a close button in place of the chevron when it can be dismissed", () => {
    const onPress = jest.fn()
    const onDismiss = jest.fn()
    inMode(
      "dark",
      <PromptPill
        icon="mail"
        label="Add email"
        accessibilityLabel="Add your email address"
        onPress={onPress}
        onDismiss={onDismiss}
        dismissLabel="Hide this"
        testID="prompt"
      />,
    )
    fireEvent.press(screen.getByRole("button", { name: "Hide this" }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onPress).not.toHaveBeenCalled()
    expect(screen.queryByTestId("sg-icon-chevron")).toBeNull()
  })
})

describe("CardPill", () => {
  it("shows the card's picture, hidden from screen readers, and its amount", () => {
    const onPress = jest.fn()
    inMode(
      "light",
      <CardPill
        picture={<Text testID="picture">card</Text>}
        text="J$3,000.00"
        accessibilityLabel="Flashcard, J$3,000.00"
        onPress={onPress}
        testID="card-pill"
      />,
    )
    expect(screen.getByText("J$3,000.00")).toBeTruthy()
    expect(screen.getByTestId("card-pill-glint")).toBeTruthy()
    const hidden = screen
      .UNSAFE_getAllByProps({
        importantForAccessibility: "no-hide-descendants",
        accessibilityElementsHidden: true,
      })
      .filter((node) => node.findAllByProps({ testID: "picture" }).length > 0)
    expect(hidden.length).toBeGreaterThan(0)
    fireEvent.press(screen.getByRole("button", { name: "Flashcard, J$3,000.00" }))
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it("offers its long press to screen readers as a named action", () => {
    const onLongPress = jest.fn()
    inMode(
      "light",
      <CardPill
        picture={<Text>card</Text>}
        text="J$3,000.00"
        accessibilityLabel="Flashcard, J$3,000.00"
        onPress={jest.fn()}
        onLongPress={onLongPress}
        longPressLabel="Refresh Balance"
        testID="card-pill"
      />,
    )
    const pill = screen.getByTestId("card-pill")
    expect(pill.props.accessibilityActions).toEqual([
      { name: "refresh", label: "Refresh Balance" },
    ])
    fireEvent(pill, "accessibilityAction", { nativeEvent: { actionName: "refresh" } })
    expect(onLongPress).toHaveBeenCalledTimes(1)
  })
})
