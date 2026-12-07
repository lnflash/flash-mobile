import React from "react"
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { makeStyles } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { PillButton } from "@app/components/style-guide/pill-button"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { Surface } from "@app/components/style-guide/surface"
import { Place, sourceName, paymentAddress } from "./map-places"

export const MapAttribution = () => {
  const styles = useStyles()
  return (
    <View style={styles.credit}>
      <Text
        accessibilityRole="link"
        style={styles.creditText}
        onPress={() => Linking.openURL("https://btcmap.org/")}
      >
        BTC Map
      </Text>
      <Text
        accessibilityRole="link"
        style={styles.creditText}
        onPress={() => Linking.openURL("https://www.openstreetmap.org/copyright")}
      >
        © OpenStreetMap contributors
      </Text>
    </View>
  )
}

type Props = {
  item: Place | null
  chatEnabled: boolean
  currentUsername?: string | null
  onClose: () => void
  onPayBusiness: () => void
  onGetDirections: () => void
  onChat: () => void
}

export function BusinessCardModal({
  item,
  chatEnabled,
  currentUsername,
  onClose,
  onPayBusiness,
  onGetDirections,
  onChat,
}: Props) {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles()
  const insets = useSafeAreaInsets()
  if (!item) return null
  const canPay = Boolean(paymentAddress(item))
  const canChat =
    chatEnabled && item.source === "flash" && canPay && currentUsername !== item.username

  return (
    <Modal transparent visible animationType="slide" onRequestClose={onClose}>
      <View accessibilityViewIsModal style={[styles.modal, { paddingTop: insets.top }]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <Surface testID="merchant-detail" look={sg.sheet.surface} style={styles.sheet}>
          <ScrollView
            bounces={false}
            contentContainerStyle={[
              styles.content,
              { paddingBottom: Math.max(sg.space.page, insets.bottom) },
            ]}
          >
            <View style={styles.cap}>
              <View style={styles.avatar}>
                <SgIcon name="store" size={26} look={sg.row.glyph} />
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={LL.common.close()}
                testID="merchant-close"
                onPress={onClose}
                style={styles.close}
              >
                <SgIcon name="close" size={22} look={sg.headerIcon} />
              </Pressable>
            </View>
            <Text style={styles.source}>{sourceName[item.source]}</Text>
            <Text accessibilityRole="header" style={styles.name}>
              {item.name}
            </Text>
            {canPay && <Text style={styles.meta}>{paymentAddress(item)}</Text>}
            {item.address && <Text style={styles.meta}>{item.address}</Text>}
            {item.hours && <Text style={styles.meta}>{item.hours}</Text>}
            <View style={styles.actions}>
              <PillButton
                testID="merchant-directions"
                variant={canPay ? "secondary" : "primary"}
                icon="map"
                label={LL.MapScreen.directions()}
                onPress={onGetDirections}
              />
              {canPay && (
                <PillButton
                  testID="merchant-pay"
                  variant="primary"
                  icon="bolt"
                  label={LL.MapScreen.pay()}
                  onPress={onPayBusiness}
                />
              )}
              {canChat && (
                <PillButton
                  testID="merchant-chat"
                  variant="secondary"
                  icon="chat"
                  label={LL.MapScreen.chat()}
                  onPress={onChat}
                />
              )}
            </View>
            {(item.source === "btcmap" || item.listedOnBtcMap) && <MapAttribution />}
          </ScrollView>
        </Surface>
      </View>
    </Modal>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)
  return {
    modal: { flex: 1, justifyContent: "flex-end", backgroundColor: sg.sheet.scrim },
    sheet: { width: "100%", maxHeight: "95%", flexShrink: 1 },
    content: { padding: sg.space.page, gap: sg.space.sm },
    cap: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    avatar: {
      borderRadius: 18,
      width: 50,
      height: 50,
      backgroundColor: sg.row.avatarFill,
      alignItems: "center",
      justifyContent: "center",
    },
    close: {
      minHeight: 44,
      minWidth: 44,
      alignItems: "center",
      justifyContent: "center",
    },
    source: {
      color: sg.color.accentText,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.caption.size,
    },
    name: { color: sg.color.text, fontFamily: sg.font.bold, fontSize: 28 },
    meta: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
    },
    actions: { gap: sg.space.sm, marginTop: sg.space.lg },
    credit: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "center",
      columnGap: sg.space.md,
      backgroundColor: sg.color.page,
    },
    creditText: {
      fontSize: sg.type.caption.size,
      fontFamily: sg.font.regular,
      color: sg.color.textMuted,
      paddingVertical: sg.space.sm,
    },
  }
})
