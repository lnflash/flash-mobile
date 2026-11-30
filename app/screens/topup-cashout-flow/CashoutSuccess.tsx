import React from "react"
import { ScrollView, StyleSheet, View } from "react-native"
import { Text } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import CashoutQuote from "@app/components/topup-cashout-flow/CashoutQuote"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { statusBarTintFor } from "@app/utils/status-bar-tint"

type Props = StackScreenProps<RootStackParamList, "CashoutSuccess">

export default function CashoutSuccess({ navigation, route }: Props) {
  const { LL } = useI18nContext()
  const g = useStyleGuide()
  const summary = route.params
  return (
    <Screen backgroundColor={g.color.page} statusBar={statusBarTintFor(g.color.page)}>
      <ScrollView
        contentContainerStyle={{
          ...styles.centerScroll,
          padding: g.space.page,
          gap: g.space.xl,
        }}
      >
        <View style={[styles.center, { gap: g.space.lg }]}>
          <SgIcon name="clock" size={g.size.headerButton} look={g.row.glyph} />
          <Text
            type="h02"
            accessibilityRole="header"
            style={{ color: g.color.text, fontFamily: g.font.bold, ...styles.centerText }}
          >
            {LL.Cashout.success()}
          </Text>
        </View>
        {summary && <CashoutQuote summary={summary} />}
        <Text
          style={{
            color: g.color.textMuted,
            fontFamily: g.font.regular,
            ...styles.centerText,
          }}
        >
          {summary && !summary.estimated
            ? LL.Cashout.disclaimer()
            : LL.Cashout.internationalPending()}
        </Text>
      </ScrollView>
      <View style={{ paddingHorizontal: g.space.page, paddingVertical: g.space.sm }}>
        <PrimaryBtn
          label={LL.PaymentSuccessScreen.done()}
          onPress={() => navigation.reset({ index: 0, routes: [{ name: "Primary" }] })}
        />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  centerScroll: { flexGrow: 1, justifyContent: "center" },
  center: { alignItems: "center" },
  centerText: { textAlign: "center" },
})
