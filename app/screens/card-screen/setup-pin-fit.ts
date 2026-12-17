import type { StyleGuide } from "@app/rne-theme/style-guide"

export type SetupPinFit = {
  /** Each key's cell; undefined until the step is measured (the pad's own size). */
  keyHeight?: number
  /** The most the card above a PIN-only step may take; undefined without one. */
  stageHeight?: number
  /** Everything, the Next button last, fits the step's height. */
  fits: boolean
}

/**
 * The room the set-up PIN step has, the way the top-up entry finds its own
 * (`topUpEntryFit`): the texts above the pad and the buttons below it keep
 * their measured heights, and the keys take what is left, never more than a
 * row and a gap, never less than a header button (48 pt). A PIN-only step's
 * card is shrunk first: it gets what the full keys leave, down to two action
 * heights, and only then do the keys shrink.
 *
 * `available` is the step's column (the screen under the header, less the
 * page padding); `texts` and `buttons` are the measured blocks above and
 * below the pad; `gap` is the space between the column's rows.
 */
export const setupPinFit = ({
  available,
  texts,
  buttons,
  gap,
  withStage,
  sg,
}: {
  available: number
  texts: number
  buttons: number
  gap: number
  withStage: boolean
  sg: StyleGuide
}): SetupPinFit => {
  if (available === 0) return { fits: true }
  const rows = withStage ? 4 : 3
  const room = available - texts - buttons - (rows - 1) * gap
  const maxKey = sg.size.rowHeight + sg.space.lg
  const minKey = sg.size.headerButton
  const clamp = (key: number) => Math.min(maxKey, Math.max(minKey, key))
  if (!withStage) {
    const keyHeight = clamp(Math.floor(room / 4))
    return { keyHeight, fits: room >= 4 * keyHeight }
  }
  const stageMin = 2 * sg.size.actionHeight
  const keyHeight = clamp(Math.floor((room - stageMin) / 4))
  const stageHeight = Math.max(0, room - 4 * keyHeight)
  return { keyHeight, stageHeight, fits: room >= 4 * keyHeight }
}
