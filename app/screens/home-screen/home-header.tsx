import React, { useEffect } from "react"
import { StyleSheet, View } from "react-native"
import { useApolloClient } from "@apollo/client"
import { AuthorizationStatus } from "@react-native-firebase/messaging"
import { useIsFocused, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { FlashLogo, RoundButton } from "@app/components/style-guide"
import { saveHideBalance } from "@app/graphql/client-only-query"
import { useHideBalanceQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { addDeviceToken, requestNotificationPermission } from "@app/utils/notifications"

/**
 * The home screen's top row: profile and settings, the logo, and hide
 * balance. Price and Ask Flash, once in the header, are in More.
 */
export const HomeHeader: React.FC = () => {
  const sg = useStyleGuide()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const isAuthed = useIsAuthed()
  const isFocused = useIsFocused()
  const client = useApolloClient()
  const { LL } = useI18nContext()
  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()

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
      style={[
        styles.row,
        {
          height: sg.size.headerHeight,
          paddingHorizontal: sg.space.page,
          paddingTop: sg.space.sm,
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
      <FlashLogo />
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
})
