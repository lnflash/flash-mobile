import { useStyleGuide } from "@app/rne-theme/style-guide"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React from "react"
import { View } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { StackScreenProps } from "@react-navigation/stack"
import { makeStyles, Text } from "@rneui/themed"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// components
import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"

// utils
import { statusBarTintFor } from "@app/utils/status-bar-tint"

type Props = StackScreenProps<RootStackParamList, "CashoutSuccess">

const CashoutSuccess: React.FC<Props> = ({ navigation }) => {
  const { LL } = useI18nContext()
  const guide = useStyleGuide()

  const styles = useStyles()

  const onPressDone = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: "Primary" }],
    })
  }

  return (
    <Screen
      backgroundColor={guide.color.page}
      statusBar={statusBarTintFor(guide.color.page)}
    >
      <View style={styles.container}>
        <GaloyIcon name={"send-success"} size={128} />
        <Text type="h01" style={styles.successText}>
          {LL.Cashout.success()}
        </Text>
        <Text style={styles.disclaimer}>{LL.Cashout.disclaimer()}</Text>
      </View>
      <PrimaryBtn label="Done" onPress={onPressDone} btnStyle={styles.buttonContainer} />
    </Screen>
  )
}

export default CashoutSuccess

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      backgroundColor: g.color.page,
      paddingHorizontal: g.space.page,
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
    },
    successText: {
      fontFamily: g.font.semibold,
      textAlign: "center",
      color: g.color.text,
      marginVertical: 35,
      marginHorizontal: 30,
    },
    disclaimer: {
      fontFamily: g.font.regular,
      marginHorizontal: 20,
      color: g.color.textMuted,
    },
    buttonContainer: {
      marginBottom: 20,
      marginHorizontal: 20,
    },
  }
})
