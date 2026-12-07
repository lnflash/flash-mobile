import React from "react"
import { View, TouchableOpacity } from "react-native"
import { Text, makeStyles } from "@rneui/themed"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import Clipboard from "@react-native-clipboard/clipboard"
import { TransactionWithSwapDetails } from "@app/types/transaction"
import { useI18nContext } from "@app/i18n/i18n-react"
import { toastShow } from "@app/utils/toast"

interface SwapDetailsProps {
  transaction: TransactionWithSwapDetails
}

const truncate = (str: string, length: number): string => {
  if (str.length <= length) return str
  return str.substring(0, length) + "..."
}

export const SwapDetails: React.FC<SwapDetailsProps> = ({ transaction }) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  const handleCopy = (value: string) => {
    Clipboard.setString(value)
    toastShow({
      type: "success",
      message: (translations) => translations.common.copied(),
      position: "top",
      autoHide: true,
    })
  }

  const CopyableRow: React.FC<{ label: string; value: string; fullValue?: boolean }> = ({
    label,
    value,
    fullValue = false,
  }) => (
    <TouchableOpacity onPress={() => handleCopy(value)} style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.valueContainer}>
        <Text style={styles.value} selectable>
          {fullValue ? value : truncate(value, 20)}
        </Text>
      </View>
    </TouchableOpacity>
  )

  return (
    <Surface look={sg.list.surface} style={styles.card} contentStyle={styles.cardContent}>
      <Text style={styles.title}>{LL.TransactionDetailScreen.swapDetails()}</Text>

      {transaction.initiationVia.__typename === "InitiationViaOnChain" && (
        <CopyableRow
          label={LL.TransactionDetailScreen.destinationAddress()}
          value={transaction.initiationVia.address}
          fullValue
        />
      )}

      {transaction.swapId && (
        <CopyableRow
          label={LL.TransactionDetailScreen.swapId()}
          value={transaction.swapId}
        />
      )}

      {transaction.lockupTxId && (
        <CopyableRow
          label={LL.TransactionDetailScreen.lockupTxId()}
          value={transaction.lockupTxId}
        />
      )}

      {transaction.claimTxId && (
        <CopyableRow
          label={LL.TransactionDetailScreen.claimTxId()}
          value={transaction.claimTxId}
        />
      )}

      {transaction.swapperFeesSat !== undefined && (
        <CopyableRow
          label={LL.TransactionDetailScreen.swapFees()}
          value={`${transaction.swapperFeesSat} ${LL.common.sats()}`}
        />
      )}

      {transaction.bitcoinExpirationBlockheight !== undefined && (
        <CopyableRow
          label={LL.TransactionDetailScreen.expirationBlockHeight()}
          value={transaction.bitcoinExpirationBlockheight.toString()}
        />
      )}
    </Surface>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  card: {
    marginHorizontal: sg.space.page,
    marginBottom: sg.space.xxl,
  },
  cardContent: {
    padding: sg.space.xl,
    gap: sg.space.lg,
  },
  title: {
    fontSize: sg.type.label.size,
    fontFamily: sg.font.semibold,
    color: sg.color.text,
  },
  row: {
    gap: sg.space.xs,
    paddingTop: sg.space.lg,
    borderTopWidth: 1,
    borderTopColor: sg.color.divider,
  },
  label: {
    fontSize: sg.type.caption.size,
    fontFamily: sg.font.medium,
    color: sg.color.textMuted,
  },
  valueContainer: {
    minHeight: sg.size.headerButton,
    justifyContent: "center",
    paddingVertical: sg.space.xs,
  },
  value: {
    fontSize: sg.type.rowTitle.size,
    fontFamily: sg.font.medium,
    color: sg.color.text,
  },
}))
