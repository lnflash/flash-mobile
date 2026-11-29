import React from "react"
import { Dimensions, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { StackScreenProps } from "@react-navigation/stack"
import { useI18nContext } from "@app/i18n/i18n-react"

// components
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

// utils
import { statusBarTintFor } from "@app/utils/status-bar-tint"

// assets
import SendSuccess from "@app/assets/illustrations/send-success.svg"

const width = Dimensions.get("window").width

type Props = StackScreenProps<RootStackParamList, "InviteFriendSuccess">

const InviteFriendSuccess: React.FC<Props> = ({ navigation, route }) => {
  const { LL } = useI18nContext()
  const { bottom } = useSafeAreaInsets()
  const sg = useStyleGuide()
  const styles = useStyles()

  // Get the contact from route params, or use default
  const contact = route.params?.contact || "your friend"

  const onPressDone = () => {
    navigation.popToTop()
  }

  return (
    <Screen
      unsafe
      backgroundColor={sg.color.page}
      // The page differs between Porcelain and Obsidian, so the tint is
      // derived from the colour rather than the mode.
      statusBar={statusBarTintFor(sg.color.page)}
    >
      <View style={styles.container}>
        <Surface
          look={sg.list.surface}
          style={styles.panel}
          contentStyle={styles.panelContent}
        >
          <SendSuccess width={width / 1.6} height={width / 1.6} />
          <Text
            type="h02"
            color={sg.color.text}
            style={styles.title}
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
          >
            {LL.InviteFriend.invitationSuccessTitle({ value: contact })}
          </Text>
        </Surface>
      </View>
      <PrimaryBtn
        label={LL.InviteFriend.done()}
        onPress={onPressDone}
        // eslint-disable-next-line react-native/no-inline-styles
        btnStyle={[styles.doneBtn, { marginBottom: bottom + sg.space.md }]}
        txtStyle={styles.doneBtnText}
      />
    </Screen>
  )
}

export default InviteFriendSuccess

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    container: {
      flex: 1,
      justifyContent: "center",
      paddingHorizontal: sg.space.page,
    },
    panel: {
      alignSelf: "stretch",
    },
    panelContent: {
      alignItems: "center",
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.page + sg.space.lg,
      gap: sg.space.xl,
    },
    title: {
      textAlign: "center",
      fontFamily: sg.font.bold,
    },
    doneBtn: {
      backgroundColor: sg.color.accent,
      marginHorizontal: sg.space.page,
      minHeight: sg.size.headerButton,
      borderRadius: sg.primaryButton.surface.radius,
    },
    doneBtnText: {
      color: sg.color.accentOnFill,
      fontFamily: sg.font[sg.primaryButton.weight],
    },
  }
})
