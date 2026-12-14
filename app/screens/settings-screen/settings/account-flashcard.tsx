import { useFlashcard, useOpenFlashcard } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"

import { SettingsRow } from "../row"

export const AccountFlashcard: React.FC = () => {
  const { LL } = useI18nContext()
  // The same rule as the Home tile (ENG-616): see app/hooks/use-tap-flashcard.ts.
  const openFlashcard = useOpenFlashcard()
  // Named for the card the row opens, in the order it opens them: the Fedimint
  // Card by the name Home gives it, "Flashcard" for the BoltCard, and
  // "eCash Card" otherwise (also with no card yet).
  const { lnurl, fedimintCard } = useFlashcard()
  let title: string = LL.FlashcardV2.title()
  if (fedimintCard) title = "Fedimint Card"
  else if (lnurl) title = LL.SettingsScreen.flashcard()

  return (
    <SettingsRow
      title={title}
      leftIcon="contactlessCard"
      action={openFlashcard}
    />
  )
}
