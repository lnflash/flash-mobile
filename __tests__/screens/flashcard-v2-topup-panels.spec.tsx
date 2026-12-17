import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen, within } from "@testing-library/react-native"

import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import {
  TopUpConfirmPanel,
  TopUpEntry,
  TopUpProgress,
} from "../../app/screens/card-screen/flashcard-v2-topup-panels"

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
  chips: [{ label: "$10", onPress: jest.fn(), testID: "topup-chip-10" }],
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

describe("TopUpEntry", () => {
  it("shows the amount on the card and a chip calls back", () => {
    const onChip = jest.fn()
    inTheme(
      <TopUpEntry
        {...entryProps({
          chips: [{ label: "$10", onPress: onChip, testID: "topup-chip-10" }],
        })}
      />,
    )
    expect(within(screen.getByTestId("topup-stage-amount")).getByText("$5")).toBeTruthy()
    fireEvent.press(screen.getByTestId("topup-chip-10"))
    expect(onChip).toHaveBeenCalledTimes(1)
  })

  it("draws no PIN row when this card asks no PIN", () => {
    inTheme(<TopUpEntry {...entryProps()} />)
    expect(screen.queryByTestId("topup-pin-entry")).toBeNull()
  })

  it("the PIN row takes the keys once pressed", () => {
    const onFocus = jest.fn()
    inTheme(<TopUpEntry {...entryProps({ pinCount: 0, onFocus })} />)
    fireEvent.press(screen.getByRole("button", { name: LL.FlashcardV2.pinRow() }))
    expect(onFocus).toHaveBeenCalledWith("pin")
  })

  it("Top up is disabled until the amount can go", () => {
    const onGo = jest.fn()
    const props = entryProps({ canGo: false, onGo })
    const view = inTheme(<TopUpEntry {...props} />)
    fireEvent.press(screen.getByTestId("topup-go"))
    expect(onGo).not.toHaveBeenCalled()
    view.rerender(
      <ThemeProvider theme={createTheme({ mode: "light" })}>
        <TopUpEntry {...props} canGo />
      </ThemeProvider>,
    )
    fireEvent.press(screen.getByTestId("topup-go"))
    expect(onGo).toHaveBeenCalledTimes(1)
  })

  it("close calls onClose", () => {
    const onClose = jest.fn()
    inTheme(<TopUpEntry {...entryProps({ onClose })} />)
    fireEvent.press(screen.getByTestId("topup-close-x"))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("a digit key reaches onDigit", () => {
    const onDigit = jest.fn()
    inTheme(<TopUpEntry {...entryProps({ onDigit })} />)
    fireEvent.press(screen.getByTestId("pin-1"))
    expect(onDigit).toHaveBeenCalledWith("1")
  })
})

describe("TopUpConfirmPanel", () => {
  const confirmProps = {
    amountText: "$5",
    fromText: "Wallet",
    busy: false,
    onPay: jest.fn(),
    onClose: jest.fn(),
  }

  it("Pay names the amount and calls onPay", () => {
    const onPay = jest.fn()
    inTheme(<TopUpConfirmPanel {...confirmProps} onPay={onPay} />)
    expect(screen.getByText(LL.FlashcardV2.topUpPayAmount({ amount: "$5" }))).toBeTruthy()
    fireEvent.press(screen.getByTestId("topup-pay"))
    expect(onPay).toHaveBeenCalledTimes(1)
  })

  it("draws no fee row without a fee", () => {
    inTheme(<TopUpConfirmPanel {...confirmProps} />)
    expect(screen.queryByTestId("topup-confirm-fee")).toBeNull()
    expect(screen.queryByText(LL.FlashcardV2.topUpFeeRow())).toBeNull()
  })
})

describe("TopUpProgress", () => {
  it("hold shows the card line and a retry", () => {
    const onRetry = jest.fn()
    inTheme(
      <TopUpProgress
        amountText="$5"
        stage="hold"
        line={LL.FlashcardV2.cardTryAgain()}
        busy={false}
        action={{ kind: "retry", onPress: onRetry }}
        onDone={jest.fn()}
      />,
    )
    expect(screen.getByTestId("topup-hold-line").props.children).toBe(
      LL.FlashcardV2.cardTryAgain(),
    )
    fireEvent.press(screen.getByTestId("topup-hold-retry"))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it("done shows the line and Done calls onDone", () => {
    const onDone = jest.fn()
    inTheme(
      <TopUpProgress
        amountText="$5"
        stage="done"
        line="Loaded"
        busy={false}
        onDone={onDone}
      />,
    )
    expect(screen.getByTestId("topup-done").props.children).toBe("Loaded")
    fireEvent.press(screen.getByTestId("topup-close"))
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})
