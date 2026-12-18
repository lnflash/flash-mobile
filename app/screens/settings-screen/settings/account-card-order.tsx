import { StackNavigationProp } from "@react-navigation/stack"
import { useNavigation } from "@react-navigation/native"

import { useFeatureFlags } from "@app/config/feature-flags-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

import { SettingsRow } from "../row"

export const AccountCardOrder: React.FC = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { LL } = useI18nContext()
  const { cardOrderEnabled } = useFeatureFlags()

  if (!cardOrderEnabled) return null

  return (
    <SettingsRow
      title={LL.CardOrderScreen.getEcashCard()}
      leftIcon="contactlessCard"
      action={() => navigation.navigate("CardOrder")}
    />
  )
}
