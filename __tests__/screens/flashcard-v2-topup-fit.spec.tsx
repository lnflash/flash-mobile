/**
 * Review 5, S3: every top-up step sits on a fixed screen, so none may cut its
 * button off. The entry gives the keys what is left down to 48 points and
 * scrolls when even that does not fit; the confirm and progress steps keep
 * their button outside the part that scrolls.
 */
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen, within } from "@testing-library/react-native"

import { CardStage } from "../../app/components/card"
import { i18nObject } from "../../app/i18n/i18n-util"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import {
  TopUpConfirmPanel,
  TopUpEntry,
  TopUpProgress,
  topUpEntryFit,
  topUpEntryScrolls,
  topUpEntryStageHeight,
  topUpStageNatural,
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
// iPhone 17 (402 x 874): 62 status bar, 34 home indicator.
const PANEL_874 = 874 - 62 - 44 - 34 - 40

// The card stage at full size on these phones: the art 320 wide at 0.75 is
// 151.5 tall, then a 12 gap and the 48 amount line: 212.
const STAGE = topUpStageNatural({ windowWidth: 402, sg })

// The controls the entry measures: the chips and the PIN field
// (cardPillHeight each) and the wallet line (20), a small gap between.
const CONTROLS = 2 * sg.size.cardPillHeight + 20 + 2 * sg.space.lg
// The tall case: a unit switch, a two-line refusal and larger text on top.
const CONTROLS_TALL = CONTROLS + sg.size.cardPillHeight + 40 + 2 * sg.space.lg + 60
// The CI screenshot's controls (402 x 874, Custom selected): the chips, the
// wallet line, "This card holds Sats..." and the two-line slots note, read off
// the screenshot as about 150.
const CONTROLS_NOTES = 150

/** The fit and the stage height for one panel. */
const fitWithStage = (panelHeight: number, controlsHeight: number) => {
  const fit = topUpEntryFit({ panelHeight, controlsHeight, sg })
  const stageHeight = topUpEntryStageHeight({
    panelHeight,
    controlsHeight,
    fit,
    stageNatural: STAGE,
    sg,
  })
  return { ...fit, stageHeight }
}

/** Where Top up's bottom edge lands with the stage at the height it is given. */
const bottomWithStage = (fit: ReturnType<typeof fitWithStage>, controls: number) =>
  (fit.stageHeight ?? 0) +
  fit.gap +
  controls +
  fit.gap +
  4 * (fit.keyHeight ?? 0) +
  fit.gap +
  sg.size.actionHeight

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

describe("topUpEntryStageHeight: the card shrinks first", () => {
  it("874 pt with the two notes: the card under full size, the keys 68, no scroll", () => {
    expect(STAGE).toBe(212)
    const fit = fitWithStage(PANEL_874, CONTROLS_NOTES)
    // 694 - 150 - 4 * 68 - 64 - 3 * 16 = 160.
    expect(fit).toEqual({
      gap: sg.space.xl,
      keyHeight: sg.size.rowHeight + sg.space.lg,
      stageHeight: 160,
    })
    expect(fit.stageHeight).toBeLessThan(STAGE)
    expect(bottomWithStage(fit, CONTROLS_NOTES)).toBe(PANEL_874)
  })

  it("667 pt: the card at two action heights and 48 pt keys; with the notes it scrolls", () => {
    const fit = fitWithStage(PANEL_667, CONTROLS)
    // 563 - 140 - 4 * 48 - 64 - 3 * 12 = 131.
    expect(fit).toEqual({
      gap: sg.space.lg,
      keyHeight: sg.size.headerButton,
      stageHeight: 131,
    })
    expect(bottomWithStage(fit, CONTROLS)).toBeLessThanOrEqual(PANEL_667)

    // 563 - 150 - 4 * 48 - 64 - 36 = 121, under 128: the entry scrolls.
    const notes = fitWithStage(PANEL_667, CONTROLS_NOTES)
    expect(notes).toEqual({
      gap: sg.space.lg,
      keyHeight: sg.size.headerButton,
      stageHeight: 2 * sg.size.actionHeight,
      scroll: true,
    })
  })

  it("never grows past the card's full size, and waits for the panel", () => {
    expect(fitWithStage(2000, CONTROLS).stageHeight).toBe(STAGE)
    expect(fitWithStage(0, 0).stageHeight).toBeUndefined()
  })
})

describe("topUpEntryScrolls: the measured safety net", () => {
  const fits = { gap: sg.space.xl }
  it("scrolls when the content is taller than the panel, whatever the fit says", () => {
    expect(topUpEntryScrolls({ fit: fits, panelHeight: 694, contentHeight: 694 })).toBe(
      false,
    )
    expect(topUpEntryScrolls({ fit: fits, panelHeight: 694, contentHeight: 734 })).toBe(
      true,
    )
    expect(
      topUpEntryScrolls({
        fit: { ...fits, scroll: true },
        panelHeight: 694,
        contentHeight: 0,
      }),
    ).toBe(true)
    expect(topUpEntryScrolls({ fit: fits, panelHeight: 0, contentHeight: 734 })).toBe(
      false,
    )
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

  const entry = () =>
    inTheme(
      <TopUpEntry
        amountText="$100.00"
        focus="amount"
        onFocus={jest.fn()}
        chips={[{ label: "$10", onPress: jest.fn(), testID: "topup-chip-10" }]}
        custom={{ selected: true, onPress: jest.fn() }}
        onDigit={jest.fn()}
        onBackspace={jest.fn()}
        onClear={jest.fn()}
        walletLine="Available: $0.00 USD"
        canGo
        busy={false}
        onGo={jest.fn()}
        onClose={jest.fn()}
      />,
    )

  it("874 pt with the notes: the card draws inside the stage height, no scroll", () => {
    const view = entry()
    expect(view.UNSAFE_getByType(CardStage).props.maxHeight).toBeUndefined()
    layout("topup-entry-frame", PANEL_874)
    layout("topup-entry-controls", CONTROLS_NOTES)
    expect(view.UNSAFE_getByType(CardStage).props.maxHeight).toBe(160)
    expect(screen.getByTestId("topup-entry-scroll").props.scrollEnabled).toBe(false)
  })

  it("turns scrolling on when the measured content is taller than the panel", () => {
    entry()
    const scroll = () => screen.getByTestId("topup-entry-scroll")
    layout("topup-entry-frame", PANEL_874)
    layout("topup-entry-controls", CONTROLS_NOTES)
    expect(scroll().props.scrollEnabled).toBe(false)

    fireEvent(scroll(), "contentSizeChange", 402, PANEL_874 + 40)
    expect(scroll().props.scrollEnabled).toBe(true)

    fireEvent(scroll(), "contentSizeChange", 402, PANEL_874)
    expect(scroll().props.scrollEnabled).toBe(false)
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
