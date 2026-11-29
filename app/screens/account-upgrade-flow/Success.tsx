import { useStyleGuide } from "@app/rne-theme/style-guide"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// components
import { Screen } from "@app/components/screen"
import { statusBarTintFor } from "@app/utils/status-bar-tint"
import { PrimaryBtn } from "@app/components/buttons"

// assets
import Account from "@app/assets/illustrations/account.svg"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useAppSelector } from "@app/store/redux"
import { AccountLevel } from "@app/graphql/generated"

type Props = StackScreenProps<RootStackParamList, "AccountUpgradeSuccess">

const Success: React.FC<Props> = ({ navigation, route }) => {
  const styles = useStyles()

  const guide = useStyleGuide()
  const { LL } = useI18nContext()

  const { accountType } = useAppSelector((state) => state.accountUpgrade)

  const onComplete = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: "Primary" }],
    })
  }

  // ENG-516: capability language, not tier language. Verify applies
  // immediately; bank-payout / business upgrades are requests pending review.
  const successText = route.params?.resubmitted
    ? LL.AccountUpgrade.successResubmitted()
    : accountType === AccountLevel.Two
    ? LL.AccountUpgrade.successBankPayoutRequest()
    : accountType === AccountLevel.Three
    ? LL.AccountUpgrade.successBusinessRequest()
    : LL.AccountUpgrade.successVerified()

  return (
    <Screen
      backgroundColor={guide.color.page}
      statusBar={statusBarTintFor(guide.color.page)}
    >
      <View style={styles.wrapper}>
        <Text type="h02" bold style={styles.header}>
          {successText}
        </Text>
        <Account />
      </View>
      <PrimaryBtn label="Complete" onPress={onComplete} btnStyle={styles.btn} />
    </Screen>
  )
}

export default Success

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    wrapper: {
      backgroundColor: g.color.page,
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
    },
    header: {
      fontFamily: g.font.semibold,
      textAlign: "center",
      color: g.color.text,
    },
    btn: {
      minHeight: g.size.headerButton,
      marginHorizontal: 20,
      marginBottom: 10,
    },
  }
})
