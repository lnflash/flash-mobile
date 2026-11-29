import React from "react"
import { makeStyles } from "@rneui/themed"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// components
import { AmountInput } from "../amount-input"
import { NoteInput } from "../note-input"

type Props = {
  request: any
}

const AmountNote: React.FC<Props> = ({ request }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  if (request.type === "PayCode") return null
  return (
    <Surface
      look={sg.list.surface}
      style={styles.container}
      contentStyle={styles.content}
    >
      <AmountInput
        unitOfAccountAmount={request.unitOfAccountAmount}
        setAmount={request.setAmount}
        canSetAmount={request.canSetAmount}
        convertMoneyAmount={request.convertMoneyAmount}
        walletCurrency={request.receivingWalletDescriptor.currency}
        showValuesIfDisabled={false}
        big={false}
        newDesign={true}
      />
      <NoteInput
        onBlur={request.setMemo}
        onChangeText={request.setMemoChangeText}
        value={request.memoChangeText || ""}
        editable={request.canSetMemo}
        style={styles.note}
        big={false}
        newDesign={true}
      />
    </Surface>
  )
}

export default AmountNote

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  container: {
    alignSelf: "stretch",
    marginTop: sg.space.lg,
  },
  content: {
    padding: sg.space.sm,
    gap: sg.space.sm,
  },
  note: {
    marginTop: 0,
    borderTopWidth: 1,
    borderTopColor: sg.color.divider,
  },
}))
