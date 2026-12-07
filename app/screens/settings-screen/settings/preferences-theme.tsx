import { useColorSchemeQuery } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { SettingsRow } from "../row"

export const ThemeSetting: React.FC = () => {
  const { LL } = useI18nContext()
  const { navigate } = useNavigation<StackNavigationProp<RootStackParamList>>()

  const colorSchemeData = useColorSchemeQuery()
  let colorScheme = LL.ThemeScreen.system()

  switch (colorSchemeData?.data?.colorScheme) {
    case "light":
      colorScheme = LL.ThemeScreen.light()
      break
    case "dark":
      colorScheme = LL.ThemeScreen.dark()
      break
  }

  return (
    <SettingsRow
      title={LL.SettingsScreen.theme()}
      subtitle={colorScheme}
      leftIcon="theme"
      action={() => navigate("theme")}
    />
  )
}
