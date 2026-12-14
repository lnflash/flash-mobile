import { useFlashcard, useOpenFlashcard } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"

import { SettingsRow } from "../row"

export const AccountFlashcard: React.FC = () => {
  const { LL } = useI18nContext()
  // The same rule as the Home tile (ENG-616): see app/hooks/use-tap-flashcard.ts.
  const openFlashcard = useOpenFlashcard()
  // Named for the card the row opens: "Flashcard" only for the BoltCard,
  // "eCash Card" otherwise (also with no card yet).
  const { lnurl, fedimintCard } = useFlashcard()
  const opensBoltCard = Boolean(lnurl) && !fedimintCard

  return (
    <SettingsRow
      title={opensBoltCard ? LL.SettingsScreen.flashcard() : LL.FlashcardV2.title()}
      leftIcon="contactlessCard"
      action={openFlashcard}
    />
  )
}
