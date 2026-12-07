import React from "react"
import { Text, View } from "react-native"
import { makeStyles } from "@rneui/themed"
import { styleGuideFor } from "@app/rne-theme/style-guide"

type Props = { title: string; detail: string }

export default function CashoutCard({ title, detail }: Props) {
  const s = useStyles()
  return (
    <View style={s.row}>
      <Text style={s.label}>{title}</Text>
      <Text selectable style={s.value}>
        {detail}
      </Text>
    </View>
  )
}
const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    row: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      columnGap: g.space.lg,
      paddingVertical: g.space.sm,
    },
    label: {
      flexGrow: 1,
      color: g.color.textMuted,
      fontFamily: g.font.regular,
      fontSize: g.type.rowTitle.size,
    },
    value: {
      flexShrink: 1,
      textAlign: "right",
      color: g.color.text,
      fontFamily: g.font.semibold,
      fontSize: g.type.label.size,
      fontVariant: ["tabular-nums" as const],
    },
  }
})
