import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useEffect } from "react"
import { Text, View } from "react-native"
import { makeStyles } from "@rneui/themed"
import * as Animatable from "react-native-animatable"
import { FlashLogo } from "@app/components/style-guide/flash-logo"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { StackScreenProps } from "@react-navigation/stack"

// hooks
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAuthQuery, useRedeemInviteMutation } from "@app/graphql/generated"
import { redeemPendingInvite } from "../invite-friend/HandleInviteDeepLink"

// components
import { PrimaryBtn } from "@app/components/buttons"

type Props = StackScreenProps<RootStackParamList, "Welcome">

export const Welcome: React.FC<Props> = ({ navigation }) => {
  const isAuthed = useIsAuthed()
  const styles = useStyles()

  const { data } = useAuthQuery({ skip: !isAuthed })
  const [redeemInviteMutation] = useRedeemInviteMutation()

  useEffect(() => {
    // Check and redeem pending invite when user reaches Welcome screen.
    // Fire-and-forget: redeemPendingInvite handles its own errors/alerts.
    if (isAuthed) {
      redeemPendingInvite(redeemInviteMutation, true)
    }
  }, [isAuthed, redeemInviteMutation])

  const onPressStart = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: "Primary" }],
    })
  }

  return (
    <Animatable.View style={{ flex: 1 }} animation={"fadeInUp"}>
      <View style={styles.container}>
        <FlashLogo />
        <View style={styles.greeting}>
          <Text style={styles.title}>Welcome {data?.me?.username}!</Text>
        </View>
        <View style={styles.btnContainer}>
          <PrimaryBtn label="Let’s get started 🚀" onPress={onPressStart} />
        </View>
      </View>
    </Animatable.View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const guide = styleGuideFor(mode)
  return {
    container: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: guide.color.page,
      padding: guide.space.page,
    },
    greeting: { marginVertical: guide.space.page },
    title: {
      color: guide.color.text,
      fontFamily: guide.font.semibold,
      fontSize: guide.nameCard.avatar.letterSize,
      textAlign: "center",
    },
    btnContainer: { width: "80%" },
  }
})
