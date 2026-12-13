import React, { useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { Screen } from "@app/components/screen"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { TranslationFunctions } from "@app/i18n/i18n-types"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { visaCardGalleryAllowed } from "@app/screens/visa-card-screen/visa-card-gallery"

import { activityGalleryCounts, ActivityStandIn } from "./activity-gallery"
import { MoreIslands, MoreItem } from "./more-islands"

export const moreGalleryKeys = ["all", "prod", "basic", "min"] as const
type Key = (typeof moreGalleryKeys)[number]

/** Which entries each state holds, by the keys Home gives them. */
const STATES: Record<Key, string[]> = {
  all: [
    "scan-card",
    "visa-card",
    "swap",
    "topup-cashout",
    "price",
    "bitcoin-mode",
    "ask-flash",
  ],
  prod: ["scan-card", "swap", "topup-cashout", "price", "bitcoin-mode", "ask-flash"],
  basic: ["scan-card", "price", "bitcoin-mode"],
  min: ["scan-card", "price"],
}

/** Every entry as Home draws it, with a handler that only closes the islands. */
export const moreGalleryItems = (
  key: Key,
  LL: TranslationFunctions,
  close: () => void,
): MoreItem[] => {
  const all: MoreItem[] = [
    {
      key: "scan-card",
      group: "card",
      picture: "ecash",
      icon: "contactlessCard",
      label: LL.HomeScreen.scanCard(),
      onPress: close,
    },
    {
      key: "visa-card",
      group: "card",
      picture: "visa",
      icon: "contactlessCard",
      label: LL.VisaCard.title(),
      onPress: close,
    },
    {
      key: "swap",
      group: "tool",
      icon: "swap",
      label: LL.ConversionDetailsScreen.title(),
      onPress: close,
    },
    {
      key: "topup-cashout",
      group: "tool",
      icon: "topUpCashOut",
      label: LL.HomeScreen.topUpCashOut(),
      onPress: close,
    },
    {
      key: "price",
      group: "tool",
      icon: "price",
      label: LL.HomeScreen.price(),
      onPress: close,
    },
    {
      key: "bitcoin-mode",
      group: "pill",
      icon: "bitcoin",
      label: LL.common.bitcoin(),
      checked: true,
      onPress: close,
    },
    {
      key: "ask-flash",
      group: "pill",
      icon: "sparkle",
      label: LL.HomeScreen.askFlash(),
      onPress: close,
    },
  ]
  return all.filter((item) => STATES[key].includes(item.key))
}

/**
 * The More islands in a few fixed states, for design review on test servers.
 * A chip opens the real islands with fake entries; closing returns here. The
 * activity chips open Home's recent activity panel over that many fake rows.
 */
export const MoreIslandsGalleryScreen: React.FC = () => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const [key, setKey] = useState<Key>("all")
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<number>()

  if (!visaCardGalleryAllowed(appConfig.galoyInstance.id)) return null

  const close = () => setOpen(false)

  return (
    <Screen
      preset="fixed"
      style={{ paddingHorizontal: sg.space.page, paddingVertical: sg.space.lg }}
    >
      <View style={[styles.chips, { gap: sg.space.sm }]}>
        {moreGalleryKeys.map((item) => (
          <Pressable
            key={item}
            onPress={() => {
              setKey(item)
              setOpen(true)
            }}
            testID={`more-gallery-${item}`}
            accessibilityRole="button"
            accessibilityLabel={item}
            style={[
              styles.chip,
              {
                backgroundColor: item === key ? sg.color.text : sg.row.avatarFill,
                borderColor: sg.row.avatarBorder,
              },
            ]}
          >
            <Text
              style={{
                color: item === key ? sg.color.page : sg.color.text,
                fontFamily: sg.font.medium,
                fontSize: sg.type.label.size,
              }}
            >
              {item}
            </Text>
          </Pressable>
        ))}
        {activityGalleryCounts.map((count) => (
          <Pressable
            key={`activity-${count}`}
            onPress={() => setRows(count)}
            testID={`activity-gallery-${count}`}
            accessibilityRole="button"
            accessibilityLabel={`activity ${count}`}
            style={[
              styles.chip,
              { backgroundColor: sg.row.avatarFill, borderColor: sg.row.avatarBorder },
            ]}
          >
            <Text
              style={{
                color: sg.color.text,
                fontFamily: sg.font.medium,
                fontSize: sg.type.label.size,
              }}
            >
              {`activity ${count}`}
            </Text>
          </Pressable>
        ))}
      </View>
      <ActivityStandIn count={rows} onClose={() => setRows(undefined)} />
      <MoreIslands
        isVisible={open}
        onClose={close}
        items={moreGalleryItems(key, LL, close)}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  chip: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
})
