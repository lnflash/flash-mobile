import React from "react"
import { Icon, makeStyles, Text } from "@rneui/themed"
import { TextStyle, View } from "react-native"
import moment from "moment"

// components
import HideableArea from "../hideable-area/hideable-area"
import { Surface } from "../style-guide"

// hooks
import { useDisplayCurrency } from "@app/hooks"
import { useHideBalanceQuery } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

// types
import { ConvertMoneyAmount } from "@app/screens/send-bitcoin-screen/payment-details"
import { DisplayCurrency, toBtcMoneyAmount } from "@app/types/amounts"

type TransactionItem = {
  date: string
  sats: string
}

type Props = {
  transactions?: TransactionItem[]
  convertMoneyAmount: ConvertMoneyAmount
}

const RecentActivity: React.FC<Props> = ({ transactions, convertMoneyAmount }) => {
  const styles = useStyles()
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const { formatMoneyAmount } = useDisplayCurrency()

  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()

  const renderItem = (item: TransactionItem) => {
    const sats = parseInt(item.sats.replaceAll(",", ""), 10)

    const convertedAmount = convertMoneyAmount(toBtcMoneyAmount(sats), DisplayCurrency)

    const formattedAmount = formatMoneyAmount({
      moneyAmount: convertedAmount,
      noSymbol: false,
    })

    return (
      <View style={styles.row} key={item.date}>
        <View style={styles.avatar}>
          <Icon
            name={sats < 0 ? "arrow-up" : "arrow-down"}
            size={guide.size.icon.row}
            type="ionicon"
            color={sats < 0 ? guide.row.outAmount : guide.row.inAmount}
          />
        </View>
        <Text type="bl" style={styles.date}>
          {moment(item.date).format("MMM Do, h:mm a")}
        </Text>
        <View style={styles.column}>
          <HideableArea isContentVisible={hideBalance}>
            <Text type="bl" style={sats < 0 ? styles.amountOut : styles.amountIn}>
              {formattedAmount}
            </Text>
            <Text type="caption" style={styles.sats}>{`${item.sats} SATS`}</Text>
          </HideableArea>
        </View>
      </View>
    )
  }

  return (
    <Surface
      look={guide.list.surface}
      style={styles.container}
      contentStyle={styles.content}
    >
      <Text type="bl" bold style={styles.title}>
        {LL.CardScreen.recentActivity()}
      </Text>
      {transactions?.map((el) => renderItem(el))}
    </Surface>
  )
}

export default RecentActivity

/** Equal-width digits (style guide rule 8). */
const TABULAR_NUMS: TextStyle["fontVariant"] = ["tabular-nums"]

const useStyles = makeStyles(({ mode }) => {
  const guide = styleGuideFor(mode)
  const amount = {
    fontFamily: guide.font.semibold,
    fontSize: guide.type.rowTitle.size,
    lineHeight: guide.type.rowTitle.lineHeight,
    fontVariant: TABULAR_NUMS,
  }
  return {
    container: {
      flex: 1,
      marginHorizontal: guide.space.page,
      marginBottom: guide.space.xl,
    },
    content: {
      paddingHorizontal: guide.space.xl,
      paddingBottom: guide.space.sm,
    },
    title: {
      minHeight: guide.size.listHeaderHeight,
      textAlignVertical: "center",
      paddingTop: guide.space.xl,
      color: guide.color.text,
      fontFamily: guide.font.semibold,
    },
    row: {
      minHeight: guide.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: guide.space.tight,
    },
    avatar: {
      width: guide.size.rowAvatar,
      height: guide.size.rowAvatar,
      borderRadius: guide.size.rowAvatar / 2,
      borderWidth: 1,
      borderColor: guide.row.avatarBorder,
      backgroundColor: guide.row.avatarFill,
      alignItems: "center",
      justifyContent: "center",
    },
    date: {
      marginLeft: guide.space.lg,
      color: guide.color.text,
      fontFamily: guide.font.medium,
      fontSize: guide.type.rowTitle.size,
      lineHeight: guide.type.rowTitle.lineHeight,
    },
    column: {
      flex: 1,
      alignItems: "flex-end",
    },
    amountIn: { ...amount, color: guide.row.inAmount },
    amountOut: { ...amount, color: guide.row.outAmount },
    sats: {
      color: guide.color.textMuted,
      fontSize: guide.type.caption.size,
      lineHeight: guide.type.caption.lineHeight,
      fontVariant: TABULAR_NUMS,
    },
  }
})
