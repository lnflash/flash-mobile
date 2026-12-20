import React from "react"

import { RecipientCard, RecipientRow } from "@app/components/style-guide"
import { routeNames } from "@app/components/style-guide/transaction-badge"
import { useI18nContext } from "@app/i18n/i18n-react"

import { PaidRecipient } from "./known-recipients"

/** Rows drawn at once; the record itself can hold hundreds. */
const MOST_SHOWN = 30

type Props = {
  recipients: readonly PaidRecipient[]
  onSelect: (recipient: PaidRecipient) => void
}

/**
 * The people and Lightning addresses this account has paid before, under the
 * Send screen's destination field, most recent first. Tapping one goes on to
 * the next screen. Only the most recent are drawn; typing in the field
 * narrows the list, so an older one is found by name.
 */
export const PaidBeforeList: React.FC<Props> = ({ recipients, onSelect }) => {
  const { LL } = useI18nContext()

  if (recipients.length === 0) return null

  return (
    <RecipientCard
      title={LL.SendBitcoinDestinationScreen.paidBefore()}
      count={recipients.length}
      testID="paid-before-list"
    >
      {recipients.slice(0, MOST_SHOWN).map((recipient) => {
        const route = recipient.kind === "flash" ? "flash" : "lightning"
        return (
          <RecipientRow
            key={recipient.key}
            title={recipient.destination}
            subtitle={routeNames[route]}
            route={route}
            onPress={() => onSelect(recipient)}
            testID={`paid-before-${recipient.destination}`}
          />
        )
      })}
    </RecipientCard>
  )
}
