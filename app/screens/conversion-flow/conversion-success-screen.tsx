import React, { useEffect } from "react"
import { View } from "react-native"

import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { Screen } from "@app/components/screen"
import {
  FlashSuccessMark,
  SuccessIconAnimation,
  SuccessTextAnimation,
} from "@app/components/success-animation"
import { SUCCESS_RETURN_MS } from "@app/components/success-animation/config"
import { SuccessTitle } from "@app/components/success-animation/success-title"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { RouteProp, useNavigation, useRoute } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { Text, makeStyles } from "@rneui/themed"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  successText: {
    textAlign: "center",
    color: sg.color.text,
    fontFamily: sg.font.bold,
  },
  pendingText: {
    textAlign: "center",
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
  },
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: sg.space.page,
    gap: sg.space.xl,
  },
  // The container centres its children, so the animated wrapper would shrink
  // to fit its content and the stretched card with it (ENG-926). Stretch the
  // wrapper so the card spans the content width.
  receiptSlot: {
    alignSelf: "stretch",
  },
  receipt: {
    alignSelf: "stretch",
  },
  receiptContent: {
    paddingHorizontal: sg.space.xl,
    paddingVertical: sg.space.lg,
    alignItems: "center",
  },
  screen: {
    flexGrow: 1,
  },
}))

export const ConversionSuccessScreen = () => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, "conversionSuccess">>()
  const route = useRoute<RouteProp<RootStackParamList, "conversionSuccess">>()
  // A conversion that reached the network but has not settled must not claim
  // it completed — the funds have not moved yet, and it can still fail.
  const pending = route.params?.pending === true

  const { LL } = useI18nContext()
  // Leave an unsettled conversion on screen long enough to actually read.
  const CALLBACK_DELAY = pending ? 5000 : SUCCESS_RETURN_MS
  useEffect(() => {
    const navigateToHomeTimeout = setTimeout(navigation.popToTop, CALLBACK_DELAY)
    return () => clearTimeout(navigateToHomeTimeout)
  }, [navigation, CALLBACK_DELAY])

  return (
    <Screen preset="scroll" style={styles.screen} backgroundColor={sg.color.page}>
      <View style={styles.container}>
        {pending ? (
          <SuccessIconAnimation>
            <GaloyIcon name={"payment-pending"} size={128} />
          </SuccessIconAnimation>
        ) : (
          <FlashSuccessMark
            size={128}
            accessibilityLabel={LL.ConversionSuccessScreen.message()}
          />
        )}
        <SuccessTextAnimation style={styles.receiptSlot}>
          <Surface
            look={sg.list.surface}
            style={styles.receipt}
            contentStyle={styles.receiptContent}
          >
            {pending ? (
              // Same copy the send flow already uses for an unconfirmed payment
              // (payment-status-indicator.tsx), so it is translated everywhere.
              <Text type="p1" style={styles.pendingText}>
                {LL.SendBitcoinScreen.notConfirmed()}
              </Text>
            ) : (
              <SuccessTitle>{LL.ConversionSuccessScreen.message()}</SuccessTitle>
            )}
          </Surface>
        </SuccessTextAnimation>
      </View>
    </Screen>
  )
}
