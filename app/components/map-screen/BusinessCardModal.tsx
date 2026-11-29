import React, { memo } from "react"
import {
  View,
  TouchableOpacity,
  Linking,
  Modal,
  StyleSheet as RNStyleSheet,
} from "react-native"
import { Text } from "@rneui/themed"
import Icon from "react-native-vector-icons/Ionicons"
import { useI18nContext } from "@app/i18n/i18n-react"

import { useStyleGuide } from "@app/rne-theme/style-guide"
import { PillButton } from "@app/components/style-guide/pill-button"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { Surface } from "@app/components/style-guide/surface"

type MarkerItem = {
  username: string
  source: "blink" | "flash"
  mapInfo: {
    title: string
    coordinates: {
      latitude: number
      longitude: number
    }
  }
  acceptsFlash?: boolean
  redeemTopup?: boolean
  hasRewards?: boolean
}

type Props = {
  visible: boolean
  item: MarkerItem | null
  chatEnabled: boolean
  currentUsername?: string | null
  onClose: () => void
  onPayBusiness: () => void
  onGetDirections: () => void
  onChat: () => void
}

const SERVICE_BADGES = [
  {
    key: "acceptsFlash",
    icon: "card-outline",
    labelKey: "serviceFlashPay",
  },
  {
    key: "redeemTopup",
    icon: "cash-outline",
    labelKey: "serviceCash",
  },
  {
    key: "hasRewards",
    icon: "gift-outline",
    labelKey: "serviceRewards",
  },
] as const

export const BusinessCardModal: React.FC<Props> = memo(
  ({
    visible,
    item,
    chatEnabled,
    currentUsername,
    onClose,
    onPayBusiness,
    onGetDirections,
    onChat,
  }) => {
    const sg = useStyleGuide()
    const { LL } = useI18nContext()

    if (!item) return null

    const firstLetter = item.mapInfo.title.charAt(0).toUpperCase()

    // Chat is available when feature is enabled and merchant has a username
    // (npub resolves asynchronously when tapped)
    const chatAvailable =
      chatEnabled && !!item.username && item.username !== currentUsername

    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <TouchableOpacity
          style={[modalStyles.backdrop, { backgroundColor: sg.sheet.scrim }]}
          activeOpacity={1}
          onPress={onClose}
        >
          <View />
        </TouchableOpacity>
        <View style={modalStyles.bottomContainer}>
          <Surface
            look={sg.sheet.surface}
            style={styles.card}
            contentStyle={{ paddingBottom: sg.space.page * 2 }}
          >
            <TouchableOpacity
              style={styles.closeButton}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={LL.common.close()}
              hitSlop={sg.space.sm}
            >
              <SgIcon name="close" size={sg.size.icon.header} look={sg.headerIcon} />
            </TouchableOpacity>

            <View style={[styles.header, { padding: sg.space.xl }]}>
              <View style={[styles.logoContainer, { marginBottom: sg.space.lg }]}>
                <Surface
                  look={sg.nameCard.avatar.surface}
                  style={styles.logoCircle}
                  contentStyle={styles.center}
                >
                  <Text
                    style={{
                      color: sg.color.text,
                      fontFamily: sg.font.bold,
                      fontSize: sg.type.button.size,
                    }}
                  >
                    {firstLetter}
                  </Text>
                </Surface>
                <View
                  style={[styles.verifiedBadge, { backgroundColor: sg.row.badgeRing }]}
                >
                  <SgIcon
                    name="check"
                    size={sg.size.icon.row}
                    look={{ color: sg.color.text, strokeWidth: sg.row.badgeArrowStroke }}
                  />
                </View>
              </View>
              <Text
                style={[
                  styles.centeredText,
                  {
                    color: sg.color.text,
                    fontFamily: sg.font.bold,
                    fontSize: sg.type.button.size,

                    marginBottom: sg.space.xs,
                  },
                ]}
              >
                {item.mapInfo.title}
              </Text>
              <Text
                style={{
                  color: sg.color.textMuted,
                  fontFamily: sg.font.medium,
                  fontSize: sg.type.caption.size,
                  lineHeight: sg.type.caption.lineHeight,
                }}
              >
                @{item.username}
              </Text>
            </View>

            <View
              style={{
                paddingHorizontal: sg.space.xl,
                paddingVertical: sg.space.sm,
              }}
            >
              <Text
                style={[
                  styles.sectionLabel,
                  {
                    color: sg.color.textMuted,
                    fontFamily: sg.font.semibold,
                    fontSize: sg.type.caption.size,
                    lineHeight: sg.type.caption.lineHeight,

                    marginBottom: sg.space.sm,
                  },
                ]}
              >
                {LL.MapScreen.availableServices()}
              </Text>
              <View style={[styles.badgesContainer, { gap: sg.space.page }]}>
                {SERVICE_BADGES.map((badge) => {
                  const isActive = (item as Record<string, unknown>)[badge.key] !== false
                  const color = isActive ? sg.color.text : sg.color.textMuted
                  return (
                    <View
                      key={badge.key}
                      style={[styles.badgeItem, { gap: sg.space.xs }]}
                    >
                      <Icon
                        name={badge.icon}
                        size={sg.size.icon.row}
                        color={isActive ? sg.row.glyph.color : sg.color.textMuted}
                      />
                      <Text
                        style={{
                          color,
                          fontFamily: sg.font.semibold,
                          fontSize: sg.type.caption.size,
                          lineHeight: sg.type.caption.lineHeight,
                        }}
                      >
                        {LL.MapScreen[badge.labelKey]()}
                      </Text>
                    </View>
                  )
                })}
              </View>
            </View>

            <View
              style={{
                paddingHorizontal: sg.space.xl,
                paddingTop: sg.space.lg,
                gap: sg.space.sm,
              }}
            >
              <View style={[styles.actionsRow, { gap: sg.space.sm }]}>
                <PillButton
                  variant="secondary"
                  icon="map"
                  label={LL.MapScreen.directions()}
                  onPress={() => {
                    const { latitude, longitude } = item.mapInfo.coordinates
                    Linking.openURL(
                      `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
                    )
                    onClose()
                  }}
                />
                {chatAvailable && (
                  <PillButton
                    variant="secondary"
                    icon="chat"
                    label={LL.MapScreen.chat()}
                    onPress={onChat}
                  />
                )}
              </View>
              <PillButton
                variant="primary"
                icon="bolt"
                label={LL.MapScreen.payFlashpoint()}
                onPress={onPayBusiness}
                style={styles.primaryAction}
              />
            </View>
          </Surface>
        </View>
      </Modal>
    )
  },
)
BusinessCardModal.displayName = "BusinessCardModal"

const modalStyles = RNStyleSheet.create({
  backdrop: {
    flex: 1,
  },
  bottomContainer: {
    justifyContent: "flex-end",
  },
})

const styles = RNStyleSheet.create({
  sectionLabel: { textTransform: "uppercase" },
  centeredText: { textAlign: "center" },
  card: {
    width: "100%",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  closeButton: {
    position: "absolute",
    top: 12,
    right: 12,
    zIndex: 10,
    padding: 4,
  },
  header: {
    alignItems: "center",
  },
  logoContainer: {
    position: "relative",
  },
  logoCircle: {
    width: 56,
    height: 56,
  },
  verifiedBadge: {
    position: "absolute",
    bottom: -2,
    right: -2,
    borderRadius: 10,
  },
  badgesContainer: {
    flexDirection: "row",
    justifyContent: "center",
  },
  badgeItem: {
    alignItems: "center",
  },
  actionsRow: {
    flexDirection: "row",
  },
  primaryAction: {
    flexGrow: 0,
  },
})
