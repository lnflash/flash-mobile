import { styleGuideFor } from "@app/rne-theme/style-guide"
import { View } from "react-native"
import { makeStyles } from "@rneui/themed"

// components
import { AccountId } from "./id"
import { AccountBanner } from "./banner"
import { Screen } from "@app/components/screen"
import { DangerZoneSettings } from "./settings/danger-zone"
import { AccountDeleteContextProvider } from "./account-delete-context"
import { UpgradeTrialAccount } from "./settings/upgrade-trial-account"

export const AccountScreen: React.FC = () => {
  const styles = useStyles()

  return (
    <AccountDeleteContextProvider>
      <Screen preset="scroll" keyboardShouldPersistTaps="handled">
        <View style={styles.outer} testID="account-screen-scroll-view">
          <AccountBanner />
          <AccountId />
          <UpgradeTrialAccount />
          <DangerZoneSettings />
        </View>
      </Screen>
    </AccountDeleteContextProvider>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    outer: {
      paddingVertical: g.space.xl,
      paddingHorizontal: g.space.page,
      rowGap: g.space.xl,
    },
  }
})
