import { useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useEffect } from "react"
import { Text, View } from "react-native"
import { makeStyles } from "@rneui/themed"
import * as Animatable from "react-native-animatable"
import { FlashLogo } from "@app/components/style-guide/flash-logo"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { StackScreenProps } from "@react-navigation/stack"

// assets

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

  const guide = useStyleGuide()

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
      <View
        style={[
          styles.container,
          { backgroundColor: guide.color.page, padding: guide.space.page },
        ]}
      >
        <FlashLogo />
        <View style={{ marginVertical: guide.space.page }}>
          <Text
            style={[
              styles.title,
              {
                color: guide.color.text,
                fontFamily: guide.font.semibold,
                textShadowRadius: 0,
              },
            ]}
          >
            Welcome {data?.me?.username}!
          </Text>
        </View>
        <View style={styles.btnContainer}>
          <PrimaryBtn label="Let’s get started 🚀" onPress={onPressStart} />
        </View>
      </View>
    </Animatable.View>
  )
}

const useStyles = makeStyles(({ colors }) => ({
  container: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: colors.background,
  },
  bouncingText: {
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 5,
    marginBottom: 20,
  },
  title: {
    fontSize: 36,
    color: colors.primary3,
    textAlign: "center",
    textShadowColor: "rgba(40, 110, 12, 0.3)",
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 10,
  },
  logo: {
    width: "30%",
    height: "70%",
    resizeMode: "contain",
    shadowColor: colors.black, // Shadow color
    shadowOffset: { width: 0, height: 5 }, // Shadow position
    shadowOpacity: 0.3, // Shadow transparency
    shadowRadius: 8, // Shadow blur
  },
  btnContainer: {
    width: "80%",
  },
}))
