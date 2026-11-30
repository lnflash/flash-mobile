// Moved whole from the old WalletOverview spec, which the home screen's
// replacement retired: the card the home screen shows is the attached one.
import { attachedCard } from "../../app/hooks/use-attached-cashu-card"
import type { KnownCard } from "../../app/store/redux/slices/flashcardV2Slice"

const card = (over: Partial<KnownCard> = {}): KnownCard => ({
  pubkey: "02" + "51".repeat(32),
  version: "2.0",
  pinState: "unset",
  owned: true,
  needsUpdate: false,
  limits: { day: 0, allowance: 0 },
  lastBalance: 1289,
  lastSeenAt: 1_000,
  unit: "sat",
  ...over,
})

describe("attachedCard", () => {
  it("is the card attached to the app, and none once it is detached, whatever else is on record", () => {
    const older = card({ pubkey: "03" + "ae".repeat(32), lastSeenAt: 1_000 })
    const current = card({ lastSeenAt: 2_000 })
    const cards = { [older.pubkey]: older, [current.pubkey]: current }
    expect(attachedCard({ cards, attachedPubkey: current.pubkey })).toBe(current)
    expect(attachedCard({ cards, attachedPubkey: older.pubkey })).toBe(older)
    // Remove card detached it: an older card on record never shows instead.
    expect(attachedCard({ cards })).toBeUndefined()
    expect(attachedCard({ cards: {} })).toBeUndefined()
  })
})
