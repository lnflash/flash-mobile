/**
 * Review 5, S3: every top-up step sits on a fixed screen, so none may cut its
 * button off. The entry gives the keys what is left down to 48 points and
 * scrolls when even that does not fit; the confirm and progress steps keep
 * their button outside the part that scrolls.
 */
import React from "react"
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
import { porcelain as sg } from "../../app/rne-theme/style-guide"

loadLocale("en")

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))

const inTheme = (node: React.ReactElement) =>
  render(<ThemeProvider theme={createTheme({ mode: "light" })}>{node}</ThemeProvider>)

// The entry's panel: the screen less the status bar, the stack header (44),
// the home indicator and 40 of padding, as the set-up fit spec counts it.
// iPhone SE (667): 20 status bar, no home indicator. iPhone 16 Pro Max (932):
// 59 status bar, 34 home indicator.
const PANEL_667 = 667 - 20 - 44 - 0 - 40
const PANEL_932 = 932 - 59 - 44 - 34 - 40

// The controls the entry measures: the chips and the PIN field
// (cardPillHeight each) and the wallet line (20), a small gap between.
const CONTROLS = 2 * sg.size.cardPillHeight + 20 + 2 * sg.space.lg
// The tall case: a unit switch, a two-line refusal and larger text on top.
const CONTROLS_TALL = CONTROLS + sg.size.cardPillHeight + 40 + 2 * sg.space.lg + 60

/** Where Top up's bottom edge lands with the card at its smallest. */
const bottomOfTopUp = (fit: ReturnType<typeof topUpEntryFit>, controls: number) =>
  2 * sg.size.actionHeight +
  fit.gap +
  controls +
  fit.gap +
  4 * (fit.keyHeight ?? 0) +
  fit.gap +
  sg.size.actionHeight

describe("topUpEntryFit keeps Top up on screen", () => {
  for (const [name, panel] of [
    ["667 pt", PANEL_667],
    ["932 pt", PANEL_932],
  ] as const) {
    it(`${name}: 48 to 68 pt keys, the card at least two action heights, no scroll`, () => {
      const fit = topUpEntryFit({ panelHeight: panel, controlsHeight: CONTROLS, sg })
      expect(fit.scroll).toBeUndefined()
      expect(fit.keyHeight).toBeGreaterThanOrEqual(sg.size.headerButton)
      expect(fit.keyHeight).toBeLessThanOrEqual(sg.size.rowHeight + sg.space.lg)
      expect(bottomOfTopUp(fit, CONTROLS)).toBeLessThanOrEqual(panel)
    })
  }

  it("932 pt has room for the largest keys and the large gap", () => {
    const fit = topUpEntryFit({ panelHeight: PANEL_932, controlsHeight: CONTROLS, sg })
    expect(fit).toEqual({ gap: sg.space.xl, keyHeight: sg.size.rowHeight + sg.space.lg })
  })

  it("cannot fit at 667 pt with tall controls: 48 pt keys and the entry scrolls", () => {
    const fit = topUpEntryFit({
      panelHeight: PANEL_667,
      controlsHeight: CONTROLS_TALL,
      sg,
    })
    expect(fit).toEqual({
      gap: sg.space.lg,
      keyHeight: sg.size.headerButton,
      scroll: true,
    })
    expect(bottomOfTopUp(fit, CONTROLS_TALL)).toBeGreaterThan(PANEL_667)
  })
})

describe("the panels never hide their button", () => {
  const layout = (testID: string, height: number) =>
    fireEvent(screen.getByTestId(testID), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 375, height } },
    })

  it("the entry scrolls only when it cannot fit, with Top up inside it", () => {
    inTheme(
      <TopUpEntry
        amountText="$5"
        focus="pin"
        onFocus={jest.fn()}
        chips={[{ label: "$10", onPress: jest.fn(), testID: "topup-chip-10" }]}
        pinCount={4}
        onDigit={jest.fn()}
        onBackspace={jest.fn()}
        onClear={jest.fn()}
        walletLine="Wallet $20"
        canGo
        busy={false}
        onGo={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    const scroll = () => screen.getByTestId("topup-entry-scroll")
    expect(within(scroll()).getByTestId("topup-go")).toBeTruthy()

    layout("topup-entry-frame", PANEL_932)
    layout("topup-entry-controls", CONTROLS)
    expect(scroll().props.scrollEnabled).toBe(false)

    layout("topup-entry-frame", PANEL_667)
    layout("topup-entry-controls", CONTROLS_TALL)
    expect(scroll().props.scrollEnabled).toBe(true)
  })

  it("confirm: the card, fee and notes scroll; Pay stays outside them", () => {
    inTheme(
      <TopUpConfirmPanel
        amountText="$5"
        feeText="$0.01"
        fromText="Wallet"
        notes={null}
        message={null}
        busy={false}
        onPay={jest.fn()}
        onClose={jest.fn()}
      />,
    )
    const scroll = screen.getByTestId("topup-confirm-scroll")
    expect(within(scroll).getByTestId("topup-confirm-top")).toBeTruthy()
    expect(within(scroll).queryByTestId("topup-pay")).toBeNull()
    expect(within(scroll).queryByTestId("topup-cancel")).toBeNull()
    expect(screen.getByTestId("topup-pay")).toBeTruthy()
  })

  it("done: the card and its line scroll; Done stays outside them", () => {
    inTheme(
      <TopUpProgress
        amountText="$5"
        stage="done"
        line="Loaded"
        busy={false}
        onDone={jest.fn()}
      />,
    )
    const scroll = screen.getByTestId("topup-progress-scroll")
    expect(within(scroll).getByTestId("topup-progress-top")).toBeTruthy()
    expect(within(scroll).queryByTestId("topup-close")).toBeNull()
    expect(screen.getByTestId("topup-close")).toBeTruthy()
  })
})
