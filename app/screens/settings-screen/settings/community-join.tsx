import { Linking } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { SettingsRow } from "../row"

export const JoinCommunitySetting: React.FC = () => {
  const { LL } = useI18nContext()
  return (
    <SettingsRow
      title={LL.support.discord()}
      subtitle={LL.support.joinTheCommunity()}
      leftIcon="chat"
      rightIcon="external"
      action={() => Linking.openURL("https://discord.gg/8jCg8eCRhF")}
    />
  )
}
