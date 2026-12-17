import { styleGuideFor } from "@app/rne-theme/style-guide"
import { SetupPinFit, setupPinFit } from "@app/screens/card-screen/setup-pin-fit"

const sg = styleGuideFor("light")

// The step's column: the screen less the status bar, the stack header (44),
// the home indicator and the set-up page's padding (20 above and below).
// iPhone SE (667): 20 status bar, no home indicator. iPhone 16 Pro Max
// (932): 59 status bar, 34 home indicator.
const COLUMN_667 = 667 - 20 - 44 - 0 - 40
const COLUMN_932 = 932 - 59 - 44 - 34 - 40

// The blocks the screen measures. Above the pad: the h02 title (30), the
// caption (16), the PIN dots (cardPillHeight) and an empty status line, with
// a gap between each. Below it: the Next button (actionHeight).
const gapOwner = sg.space.xl
const textsOwner = 30 + 16 + sg.size.cardPillHeight + 0 + 3 * gapOwner
const buttons = sg.size.actionHeight
// A PIN-only card of protocol 3.x also says who owns it, its unit and the
// settings link (about 120), with the compact gap.
const gapHolder = sg.space.xs
const textsHolder = 30 + 16 + 120 + sg.size.cardPillHeight + 0 + 4 * gapHolder

type Case = {
  name: string
  available: number
  texts: number
  gap: number
  withStage: boolean
}

/** Where the Next button's bottom edge lands in the column. */
const bottomOfNext = (fit: SetupPinFit, { texts, gap, withStage }: Case) =>
  (withStage ? (fit.stageHeight ?? 0) + gap : 0) +
  texts +
  gap +
  4 * (fit.keyHeight ?? 0) +
  gap +
  buttons

describe("setupPinFit: the set-up PIN step keeps Next on screen", () => {
  const cases: Case[] = [
    {
      name: "owner, 667 pt",
      available: COLUMN_667,
      texts: textsOwner,
      gap: gapOwner,
      withStage: false,
    },
    {
      name: "owner, 932 pt",
      available: COLUMN_932,
      texts: textsOwner,
      gap: gapOwner,
      withStage: false,
    },
    {
      name: "PIN-only, 667 pt",
      available: COLUMN_667,
      texts: textsOwner,
      gap: gapOwner,
      withStage: true,
    },
    {
      name: "PIN-only, 932 pt",
      available: COLUMN_932,
      texts: textsOwner,
      gap: gapOwner,
      withStage: true,
    },
    {
      name: "PIN-only 3.x, 667 pt",
      available: COLUMN_667,
      texts: textsHolder,
      gap: gapHolder,
      withStage: true,
    },
    {
      name: "PIN-only 3.x, 932 pt",
      available: COLUMN_932,
      texts: textsHolder,
      gap: gapHolder,
      withStage: true,
    },
  ]

  for (const c of cases) {
    it(`${c.name}: keys of 48 pt or more and Next inside the column`, () => {
      const fit = setupPinFit({ ...c, buttons, sg })
      expect(fit.fits).toBe(true)
      expect(fit.keyHeight).toBeGreaterThanOrEqual(sg.size.headerButton)
      expect(fit.keyHeight).toBeLessThanOrEqual(sg.size.rowHeight + sg.space.lg)
      expect(bottomOfNext(fit, c)).toBeLessThanOrEqual(c.available)
    })
  }

  it("an owner's keys keep their full height on the smallest phone", () => {
    const fit = setupPinFit({
      available: COLUMN_667,
      texts: textsOwner,
      buttons,
      gap: gapOwner,
      withStage: false,
      sg,
    })
    expect(fit.keyHeight).toBe(sg.size.rowHeight + sg.space.lg)
    expect(fit.stageHeight).toBeUndefined()
  })

  it("a PIN-only card shrinks before the keys do", () => {
    const tall = setupPinFit({
      available: COLUMN_932,
      texts: textsOwner,
      buttons,
      gap: gapOwner,
      withStage: true,
      sg,
    })
    const short = setupPinFit({
      available: COLUMN_667,
      texts: textsOwner,
      buttons,
      gap: gapOwner,
      withStage: true,
      sg,
    })
    expect(tall.keyHeight).toBe(sg.size.rowHeight + sg.space.lg)
    expect(tall.stageHeight).toBeGreaterThanOrEqual(2 * sg.size.actionHeight)
    expect(short.stageHeight).toBeLessThan(tall.stageHeight ?? 0)
    expect(short.keyHeight).toBe(sg.size.headerButton)
  })

  it("before it is measured the pad keeps its own size", () => {
    expect(
      setupPinFit({
        available: 0,
        texts: 0,
        buttons: 0,
        gap: gapOwner,
        withStage: true,
        sg,
      }),
    ).toEqual({
      fits: true,
    })
  })

  it("a column too short even for 48-pt keys says so (the step then scrolls)", () => {
    const fit = setupPinFit({
      available: 300,
      texts: textsOwner,
      buttons,
      gap: gapOwner,
      withStage: false,
      sg,
    })
    expect(fit.keyHeight).toBe(sg.size.headerButton)
    expect(fit.fits).toBe(false)
  })
})
