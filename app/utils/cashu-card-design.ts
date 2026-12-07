import type { CardRecord } from "./cashu-card"
import type { CardSetup } from "./cashu-card-owner-store"

export const NEW_FLASHCARD_DESIGN = "FL2"
const LEGACY_FLASHCARD_DESIGN = "FL1"

/** A completed setup for this key may name a legacy card's face on this phone. */
export const savedSetupDesign = (
  pubkey: string,
  stored?: CardSetup,
): string | undefined => {
  const setup = stored?.v === 1 ? stored : undefined
  if (setup?.status !== "set-up" || setup.intent?.cardPubkey !== pubkey) return undefined
  const design = setup.heldByCard?.design ?? setup.intent.design
  return typeof design === "string" && /^[A-Z0-9]{3}$/.test(design) ? design : undefined
}

/** Explicit zero bytes override local hints. Only an absent field uses the legacy default. */
export const readCardDesign = (
  record: CardRecord,
  pubkey: string,
  setup?: CardSetup,
): string | null =>
  record.design === undefined
    ? savedSetupDesign(pubkey, setup) ?? LEGACY_FLASHCARD_DESIGN
    : record.design
