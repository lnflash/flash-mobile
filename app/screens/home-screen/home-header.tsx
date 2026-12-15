import React, { useEffect } from "react"
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native"
import Clipboard from "@react-native-clipboard/clipboard"
import { useApolloClient } from "@apollo/client"
import { AuthorizationStatus } from "@react-native-firebase/messaging"
import { useIsFocused, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { FlashLogo, RoundButton } from "@app/components/style-guide"
import { saveHideBalance } from "@app/graphql/client-only-query"
import { useHideBalanceQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { addDeviceToken, requestNotificationPermission } from "@app/utils/notifications"
import { toastShow } from "@app/utils/toast"

type Props = {
  /** The signed-in user's username, from Home's own query; none draws no caption. */
  username?: string | null
}

/**
 * How far the username's line reaches below the header row's own 64 points:
 * the row centres the logo under its top padding, and the line sits under the
 * logo. The row adds this much padding at its foot, so the line is drawn whole
 * inside the row and the page below starts after it.
 */
const lineBelowRow = (
  sg: ReturnType<typeof useStyleGuide>,
  fontScale: number,
): number => {
  const { logo, handle, headerHeight } = sg.size
  const logoTop = sg.space.sm + (headerHeight - sg.space.sm - logo.height) / 2
  const lineBottom =
    logoTop + logo.height + handle.gap + sg.type.handle.lineHeight * fontScale
  return Math.max(0, Math.ceil(lineBottom - headerHeight))
}

/**
 * The logo with the username as a quiet caption under it (design U1). The
 * caption is placed over the header, so the logo and the row's buttons do not
 * move; a tap copies the full Lightning address.
 */
const LogoWithUsername: React.FC<{ username: string }> = ({ username }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const address = `${username}@${appConfig.galoyInstance.lnAddressHostname}`
  const { fontScale } = useWindowDimensions()
  const { logo, handle, headerHeight } = sg.size
  // The row centres the logo under its top padding, so this much of the row
  // lies below the logo. The touch target starts 48 points above the foot of
  // the row's 64 points and grows up over the logo (which has no press of its
  // own).
  const rowBelowLogo = (headerHeight - sg.space.sm - logo.height) / 2
  const touchTop = logo.height + rowBelowLogo - handle.touch
  const lineTop = logo.height + handle.gap
  // The box holds the whole line at the phone's text size: a box that ends
  // above the line's foot squeezes the text and cuts its descenders. It ends
  // where the row's foot padding (lineBelowRow) ends, never over the page.
  const boxHeight = Math.max(
    handle.touch,
    lineTop - touchTop + Math.ceil(sg.type.handle.lineHeight * fontScale),
  )

  const copy = () => {
    Clipboard.setString(address)
    toastShow({
      type: "success",
      message: (translations) =>
        translations.GaloyAddressScreen.copiedLightningAddressToClipboard(),
      currentTranslation: LL,
    })
  }

  return (
    <View style={{ width: logo.width, height: logo.height }} testID="home-logo-box">
      <FlashLogo />
      {/* The touch area is the caption's own box, not a hitSlop: Android finds
          no target in a hitSlop that reaches past the header's edge. */}
      <View
        pointerEvents="box-none"
        testID="home-username-box"
        style={[
          styles.caption,
          {
            top: touchTop,
            left: (logo.width - handle.maxWidth) / 2,
            width: handle.maxWidth,
            height: boxHeight,
          },
        ]}
      >
        <Pressable
          onPress={copy}
          accessibilityRole="button"
          accessibilityLabel={`${LL.GaloyAddressScreen.yourLightningAddress()}, ${address}`}
          accessibilityHint={LL.ReceiveScreen.copyAddress()}
          testID="home-username"
          style={[
            styles.target,
            {
              minWidth: handle.touchMinWidth,
              maxWidth: handle.maxWidth,
              height: boxHeight,
              paddingTop: lineTop - touchTop,
            },
          ]}
        >
          <View pointerEvents="none" testID="home-username-line" style={styles.line}>
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{
                color: sg.color.handle,
                fontFamily: sg.font.medium,
                fontSize: sg.type.handle.size,
                lineHeight: sg.type.handle.lineHeight,
                letterSpacing: sg.type.handle.tracking,
              }}
            >
              @{username}
            </Text>
          </View>
        </Pressable>
      </View>
    </View>
  )
}

/**
 * The home screen's top row: profile and settings, the logo, and hide
 * balance. Price and Ask Flash, once in the header, are in More. With a
 * username, a quiet caption under the logo shows it.
 */
export const HomeHeader: React.FC<Props> = ({ username }) => {
  const sg = useStyleGuide()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const isAuthed = useIsAuthed()
  const isFocused = useIsFocused()
  const client = useApolloClient()
  const { LL } = useI18nContext()
  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()
  const handle = username?.trim()
  const { fontScale } = useWindowDimensions()
  // Only a row with a caption grows, and only at its foot: the logo and the
  // buttons stay where they are.
  const below = handle ? lineBelowRow(sg, fontScale) : 0

  // Asks for notification permission once the signed-in user has been on
  // Home a moment; a no-op if already asked.
  useEffect(() => {
    let timeout: NodeJS.Timeout
    if (isAuthed && isFocused && client) {
      timeout = setTimeout(async () => {
        const result = await requestNotificationPermission()
        if (
          result === AuthorizationStatus.PROVISIONAL ||
          result === AuthorizationStatus.AUTHORIZED
        ) {
          await addDeviceToken(client)
        }
      }, 5000)
    }
    return () => timeout && clearTimeout(timeout)
  }, [isAuthed, isFocused, client])

  return (
    <View
      testID="home-header"
      style={[
        styles.row,
        {
          height: sg.size.headerHeight + below,
          paddingHorizontal: sg.space.page,
          paddingTop: sg.space.sm,
          paddingBottom: below,
        },
      ]}
    >
      <RoundButton
        size="header"
        icon="person"
        accessibilityLabel={LL.HomeScreen.profile()}
        onPress={() => navigation.navigate("settings")}
        testID="home-profile"
      />
      {handle ? <LogoWithUsername username={handle} /> : <FlashLogo />}
      <RoundButton
        size="header"
        icon={hideBalance ? "eyeOff" : "eye"}
        accessibilityLabel={
          hideBalance ? LL.HomeScreen.showBalance() : LL.HomeScreen.hideBalance()
        }
        onPress={() => saveHideBalance(client, !hideBalance)}
        testID="home-hide-balance"
      />
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  caption: { position: "absolute", alignItems: "center" },
  target: { alignItems: "center" },
  line: { flexShrink: 0 },
})
