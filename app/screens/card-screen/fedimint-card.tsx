import React, { useCallback } from "react"
import { Image, StyleSheet, useWindowDimensions, View } from "react-native"
import { useFocusEffect, useNavigation } from "@react-navigation/native"
import { Text } from "@rneui/themed"

import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"
import { useFlashcard, useTapFlashcard } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export const FedimintCardScreen = () => {
  const { fedimintCard } = useFlashcard()
  const tap = useTapFlashcard()
  const navigation = useNavigation()
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const { width } = useWindowDimensions()
  const cardWidth = Math.min(320, width - 2 * guide.space.page)

  useFocusEffect(
    useCallback(() => {
      if (!fedimintCard && navigation.canGoBack()) navigation.goBack()
    }, [fedimintCard, navigation]),
  )
  if (!fedimintCard) return null

  return (
    <Screen preset="scroll" backgroundColor={guide.color.page}>
      <View
        style={[
          styles.content,
          { width: cardWidth, gap: guide.space.page, paddingVertical: guide.space.page },
        ]}
      >
        <Image
          source={require("@app/assets/images/fedimint-card-front.png")}
          resizeMode="contain"
          style={{ width: cardWidth, height: cardWidth * (759 / 1200) }}
          accessible
          accessibilityRole="image"
          accessibilityLabel="Fedimint Card"
          testID="fedimint-card-face"
        />
        <View style={styles.version}>
          <Text type="p2" style={{ color: guide.color.textMuted }}>
            {LL.FlashcardV2.appletVersion()}
          </Text>
          <Text type="p2" bold style={{ color: guide.color.text }}>
            {fedimintCard.version}
          </Text>
        </View>
        <PrimaryBtn type="outline" label={LL.CardScreen.readNfcCard()} onPress={tap} />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  content: { alignSelf: "center" },
  version: { flexDirection: "row", justifyContent: "space-between" },
})
