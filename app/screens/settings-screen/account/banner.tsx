import { styleGuideFor } from "@app/rne-theme/style-guide"
/**
 * This component is the top banner on the settings screen
 * It shows the user their own username with a people icon
 * If the user isn't logged in, it shows Login or Create Account
 * Later on, this will support switching between accounts
 */
import { Pressable, View } from "react-native"

import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { useSettingsScreenQuery } from "@app/graphql/generated"
import { AccountLevel, useLevel } from "@app/graphql/level-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { Text, makeStyles, useTheme, Skeleton } from "@rneui/themed"

export const AccountBanner = () => {
  const styles = useStyles()
  const { LL } = useI18nContext()

  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()

  const { currentLevel } = useLevel()
  const isUserLoggedIn = currentLevel !== AccountLevel.NonAuth

  const { data, loading } = useSettingsScreenQuery({ fetchPolicy: "cache-first" })

  const usernameTitle = data?.me?.username || LL.common.flashUser()

  if (loading) return <Skeleton style={styles.outer} animation="pulse" />

  const profile = (
    <View style={styles.outer}>
      <AccountIcon size={30} />
      <Text style={styles.name}>
        {isUserLoggedIn ? usernameTitle : LL.SettingsScreen.logInOrCreateAccount()}
      </Text>
    </View>
  )
  if (isUserLoggedIn) return profile

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={LL.SettingsScreen.logInOrCreateAccount()}
      onPress={() => navigation.reset({ index: 0, routes: [{ name: "getStarted" }] })}
    >
      {profile}
    </Pressable>
  )
}

export const AccountIcon: React.FC<{ size: number }> = ({ size }) => {
  const {
    theme: { colors },
  } = useTheme()
  return <GaloyIcon name="user" size={size} backgroundColor={colors.grey4} />
}

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    name: {
      flex: 1,
      fontFamily: g.font.semibold,
      color: g.color.text,
      fontSize: g.type.button.size,
    },
    outer: {
      minHeight: g.size.rowHeight,
      backgroundColor: g.list.surface.fill,
      borderColor: g.list.surface.borderColor,
      borderRadius: g.list.surface.radius,
      paddingHorizontal: g.space.xl,
      paddingVertical: g.space.lg,
      flexDirection: "row",
      alignItems: "center",
      columnGap: g.space.lg,
    },
  }
})
