import { createSelector } from "@reduxjs/toolkit"
import { savedSetupDesign } from "@app/utils/cashu-card-design"
import { useAppSelector } from "@app/store/redux"
import type {
  FlashcardV2Slice,
  KnownCard,
} from "@app/store/redux/slices/flashcardV2Slice"

/** The card attached to the app, from the cards this phone remembers. */
export const attachedCard = createSelector(
  (slice: FlashcardV2Slice) =>
    slice.attachedPubkey ? slice.cards[slice.attachedPubkey] : undefined,
  (slice: FlashcardV2Slice) =>
    slice.attachedPubkey ? slice.setups?.[slice.attachedPubkey] : undefined,
  (card, setup): KnownCard | undefined => {
    if (!card || card.design !== undefined) return card
    const design = savedSetupDesign(card.pubkey, setup)
    return design === undefined ? card : { ...card, design }
  },
)

/**
 * The Cashu card attached to the app (ENG-616): the one this phone read last
 * while signed in, until Remove card detaches it. Logout forgets every card.
 * Undefined when no card is attached, even if the phone remembers others.
 */
export const useAttachedCashuCard = (): KnownCard | undefined =>
  useAppSelector((state) => attachedCard(state.flashcardV2))
