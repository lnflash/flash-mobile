import * as React from "react"
import { Text, View } from "react-native"
import { CloseCross } from "../../components/close-cross"
import { Screen } from "../../components/screen"
import { statusBarTintFor } from "@app/utils/status-bar-tint"
import BadgerShovelBitcoin from "./badger-shovel-01.svg"
import { MountainHeader } from "../../components/mountain-header"
import type { RootStackParamList } from "../../navigation/stack-param-lists"
import { RouteProp, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { useI18nContext } from "@app/i18n/i18n-react"
import { makeStyles, useTheme } from "@rneui/themed"
import { PillButton } from "@app/components/style-guide/pill-button"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    bottomView: {
      backgroundColor: sg.color.page,
      flex: 1,
    },

    container: {
      alignItems: "center",
      backgroundColor: sg.color.page,
      flexGrow: 1,
      paddingHorizontal: sg.space.page,
    },

    card: {
      width: "100%",
      alignItems: "center",
      padding: sg.space.page,
    },

    keepDigging: {
      flex: 0,
      minHeight: sg.size.actionHeight,
      width: "100%",
      marginTop: sg.space.xl,
    },

    divider: { flex: 0.5, minHeight: 30 },

    headerSection: {
      color: sg.color.textMuted,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
      paddingTop: sg.space.xxl,
      textAlign: "center",
    },

    titleSection: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
      fontSize: sg.type.balanceFraction.size,
      letterSpacing: sg.type.balanceFraction.tracking,
      paddingTop: sg.space.tight,
      textAlign: "center",
    },
  }
})

type Props = {
  route: RouteProp<RootStackParamList, "sectionCompleted">
}

export const SectionCompleted: React.FC<Props> = ({ route }) => {
  const {
    theme: { colors },
  } = useTheme()
  const styles = useStyles()
  const sg = useStyleGuide()

  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, "sectionCompleted">>()

  const { amount, sectionTitle } = route.params
  const { LL } = useI18nContext()
  return (
    // _orange (#FF7e1c) is a full-bleed field in both themes, so the tint comes
    // from the field, not from the theme mode (ENG-609).
    <Screen
      backgroundColor={colors._orange}
      unsafe
      statusBar={statusBarTintFor(colors._orange)}
    >
      <MountainHeader amount={amount.toString()} color={colors._orange} />
      <View style={styles.container}>
        <View style={styles.divider} />
        <Surface look={sg.list.surface} contentStyle={styles.card}>
          <BadgerShovelBitcoin />
          <Text style={styles.headerSection}>{LL.EarnScreen.sectionsCompleted()}</Text>
          <Text accessibilityRole="header" style={styles.titleSection}>
            {sectionTitle}
          </Text>
          <PillButton
            label={LL.EarnScreen.keepDigging()}
            icon="arrowRight"
            variant="primary"
            style={styles.keepDigging}
            onPress={() => navigation.navigate("Earn")}
          />
        </Surface>
      </View>
      <View style={styles.bottomView} />
      <CloseCross color={colors._white} onPress={() => navigation.navigate("Earn")} />
    </Screen>
  )
}
