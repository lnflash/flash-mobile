/**
 * The top-up panels, round three: room between the card, its controls and the
 * keys, one green ring where the keys type, a Custom chip, and a fit for short
 * phones. The panels hold nothing; these drive their callbacks.
 */
import React from "react"
import { StyleSheet } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen, within } from "@testing-library/react-native"

import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import {
  TopUpConfirmPanel,
  TopUpEntry,
  TopUpProgress,
  topUpEntryFit,
} from "../../app/screens/card-screen/flashcard-v2-topup-panels"
import { porcelain } from "../../app/rne-theme/style-guide"

loadLocale("en")

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const LL = i18nObject("en")

const inTheme = (node: React.ReactElement) =>
  render(<ThemeProvider theme={createTheme({ mode: "light" })}>{node}</ThemeProvider>)

type EntryProps = React.ComponentProps<typeof TopUpEntry>

const entryProps = (overrides: Partial<EntryProps> = {}): EntryProps => ({
  amountText: "$5",
  focus: "amount",
  onFocus: jest.fn(),
  chips: [
    { label: "$10", onPress: jest.fn(), testID: "topup-chip-10" },
    { label: "$20", onPress: jest.fn(), testID: "topup-chip-20" },
    { label: "$50", onPress: jest.fn(), testID: "topup-chip-50" },
  ],
  onDigit: jest.fn(),
  onBackspace: jest.fn(),
  onClear: jest.fn(),
  walletLine: "Wallet $20",
  canGo: true,
  busy: false,
  onGo: jest.fn(),
  onClose: jest.fn(),
  ...overrides,
})

/** The frame around the PIN field, which carries its muted opacity. */
const pinFrame = () => {
  let frame = screen.getByTestId("topup-pin-entry").parent
  while (
    frame &&
    StyleSheet.flatten(frame.props.style)?.opacity !== porcelain.disabledOpacity
  ) {
    frame = frame.parent
  }
  return frame
}

describe("TopUpEntry", () => {
  it("Custom is drawn after the presets and calls back", () => {
    const onCustom = jest.fn()
    inTheme(
      <TopUpEntry
        {...entryProps({
          custom: { selected: false, onPress: onCustom },
        })}
      />,
    )

    const custom = screen.getByTestId("topup-chip-custom")
    let row = custom.parent
    while (
      row &&
      !row.children.some(
        (sibling) =>
          typeof sibling !== "string" && sibling.props.testID === "topup-chip-10",
      )
    ) {
      row = row.parent
    }
    const order = (row?.children ?? []).map((sibling) =>
      typeof sibling === "string" ? sibling : sibling.props.testID,
    )
    expect(order).toEqual([
      "topup-chip-10",
      "topup-chip-20",
      "topup-chip-50",
      "topup-chip-custom",
    ])
    expect(screen.getByText(LL.FlashcardV2.topUpCustom())).toBeTruthy()

    fireEvent.press(custom)
    expect(onCustom).toHaveBeenCalledTimes(1)
  })

  it("a selected chip says so to a screen reader", () => {
    inTheme(
      <TopUpEntry
        {...entryProps({
          chips: [
            {
              label: "$10",
              onPress: jest.fn(),
              testID: "topup-chip-10",
              selected: true,
            },
            { label: "$20", onPress: jest.fn(), testID: "topup-chip-20" },
          ],
        })}
      />,
    )

    expect(screen.getByTestId("topup-chip-10").props.accessibilityState.selected).toBe(
      true,
    )
    expect(screen.getByTestId("topup-chip-20").props.accessibilityState.selected).toBe(
      false,
    )
  })

  it("amount focus: the amount is ringed, the PIN field is faded, and the keypad has a decimal key", () => {
    const onDecimal = jest.fn()
    inTheme(<TopUpEntry {...entryProps({ pinCount: 2, onDecimal, focus: "amount" })} />)

    expect(screen.getByTestId("topup-stage-ring")).toBeTruthy()
    expect(pinFrame()).not.toBeNull()

    fireEvent.press(screen.getByTestId("pin-decimal"))
    expect(onDecimal).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId("pin-clear")).toBeNull()
  })

  it("pin focus: the PIN field is ringed, the amount is not, and the keypad has Clear", () => {
    inTheme(<TopUpEntry {...entryProps({ pinCount: 2, focus: "pin" })} />)

    expect(screen.queryByTestId("topup-stage-ring")).toBeNull()
    const frame = StyleSheet.flatten(
      screen.getByTestId("topup-pin-entry-focus").props.style,
    )
    expect(frame.borderColor).toBe(porcelain.color.accent)
    expect(frame.borderWidth).toBeGreaterThan(0)
    expect(screen.getByTestId("pin-clear")).toBeTruthy()
  })

  it("no focus: no ring anywhere and the keys call nothing", () => {
    const onDigit = jest.fn()
    const onBackspace = jest.fn()
    const onClear = jest.fn()
    inTheme(
      <TopUpEntry
        {...entryProps({
          pinCount: 2,
          focus: "none",
          onDigit,
          onBackspace,
          onClear,
        })}
      />,
    )

    expect(screen.queryByTestId("topup-stage-ring")).toBeNull()
    expect(screen.queryByTestId("topup-pin-entry-focus")).toBeNull()

    fireEvent.press(screen.getByTestId("pin-1"))
    fireEvent.press(screen.getByTestId("pin-backspace"))
    fireEvent.press(screen.getByTestId("pin-clear"))
    expect(onDigit).not.toHaveBeenCalled()
    expect(onBackspace).not.toHaveBeenCalled()
    expect(onClear).not.toHaveBeenCalled()
  })

  it("with Custom given the amount is not pressable", () => {
    inTheme(
      <TopUpEntry
        {...entryProps({
          custom: { selected: true, onPress: jest.fn() },
        })}
      />,
    )

    expect(screen.getByTestId("topup-stage-amount").props.accessibilityRole).not.toBe(
      "button",
    )
  })

  it("Set amount replaces Top up while the amount is typed on a card that asks a PIN", () => {
    const onSetAmount = jest.fn()
    const props = entryProps({
      pinCount: 2,
      focus: "amount",
      onSetAmount,
      canSetAmount: false,
    })
    const view = inTheme(<TopUpEntry {...props} />)

    expect(screen.queryByTestId("topup-go")).toBeNull()
    expect(screen.getByTestId("topup-set-amount").props.accessibilityState.disabled).toBe(
      true,
    )
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    expect(onSetAmount).not.toHaveBeenCalled()

    view.rerender(
      <ThemeProvider theme={createTheme({ mode: "light" })}>
        <TopUpEntry {...props} canSetAmount />
      </ThemeProvider>,
    )
    fireEvent.press(screen.getByTestId("topup-set-amount"))
    expect(onSetAmount).toHaveBeenCalledTimes(1)
  })

  it("a card that asks no PIN keeps Top up while the amount is typed", () => {
    inTheme(
      <TopUpEntry
        {...entryProps({
          pinCount: undefined,
          focus: "amount",
          onSetAmount: jest.fn(),
          canSetAmount: true,
        })}
      />,
    )

    expect(screen.getByTestId("topup-go")).toBeTruthy()
    expect(screen.queryByTestId("topup-set-amount")).toBeNull()
  })

  it("topUpEntryFit: unmeasured, roomy and short", () => {
    expect(topUpEntryFit({ panelHeight: 0, controlsHeight: 0, sg: porcelain })).toEqual({
      gap: porcelain.space.xl,
      keyHeight: undefined,
    })

    expect(
      topUpEntryFit({ panelHeight: 900, controlsHeight: 160, sg: porcelain }),
    ).toEqual({
      gap: porcelain.space.xl,
      keyHeight: porcelain.size.rowHeight + porcelain.space.lg,
    })

    const short = topUpEntryFit({
      panelHeight: 500,
      controlsHeight: 160,
      sg: porcelain,
    })
    expect(short.gap).toBe(porcelain.space.lg)
    expect(short.keyHeight).toBeGreaterThanOrEqual(porcelain.size.headerButton)
  })
})

describe("TopUpConfirmPanel", () => {
  it("confirm: card and rows at the top, Pay at the bottom", () => {
    inTheme(
      <TopUpConfirmPanel
        amountText="$5"
        feeText="$0.01"
        fromText="Wallet"
        busy={false}
        onPay={jest.fn()}
        onClose={jest.fn()}
      />,
    )

    const top = screen.getByTestId("topup-confirm-top")
    expect(within(top).getByTestId("topup-confirm-fee")).toBeTruthy()
    expect(within(top).queryByTestId("topup-pay")).toBeNull()
    expect(screen.getByTestId("topup-pay")).toBeTruthy()
  })
})

describe("TopUpProgress", () => {
  it("progress: Done is outside the top group", () => {
    inTheme(
      <TopUpProgress
        amountText="$5"
        stage="done"
        line="Loaded"
        busy={false}
        onDone={jest.fn()}
      />,
    )

    expect(
      within(screen.getByTestId("topup-progress-top")).queryByTestId("topup-close"),
    ).toBeNull()
    expect(screen.getByTestId("topup-close")).toBeTruthy()
  })
})
