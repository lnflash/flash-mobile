import React from "react"
import { Dimensions, View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { StackNavigationProp } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// components
import { PrimaryBtn } from "../buttons"

// hooks
import { useTapFlashcard } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useNavigation } from "@react-navigation/native"
import { styleGuideFor } from "@app/rne-theme/style-guide"

// assets
import EmptyFlashcard from "@app/assets/icons/empty-flashcard.svg"

const width = Dimensions.get("screen").width

const EmptyCard = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const styles = useStyles()
  const { LL } = useI18nContext()
  const tapFlashcard = useTapFlashcard()

  const findFlashpoint = () => navigation.navigate("Map")

  return (
    <View style={styles.container}>
      <View style={styles.top}>
        <Text type="h03" bold style={styles.title}>
          {LL.CardScreen.noCardsTitle()}
        </Text>
        <Text type="h01" style={styles.subtitle}>
          {LL.CardScreen.noCardsYet()}
        </Text>
        <EmptyFlashcard height={width / 1.2} width={width / 1.2} style={styles.card} />
      </View>
      <PrimaryBtn
        label={LL.CardScreen.readNfcCard()}
        onPress={tapFlashcard}
        btnStyle={styles.firstAction}
      />
      <PrimaryBtn
        type="outline"
        label={LL.CardScreen.findFlashpoint()}
        onPress={findFlashpoint}
      />
    </View>
  )
}

export default EmptyCard

const useStyles = makeStyles(({ mode }) => {
  const guide = styleGuideFor(mode)
  return {
    container: {
      flex: 1,
      paddingHorizontal: guide.space.page,
      paddingBottom: guide.space.md,
      backgroundColor: guide.color.page,
    },
    top: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: guide.space.xs,
    },
    title: {
      color: guide.color.text,
      fontFamily: guide.font.bold,
      textAlign: "center",
    },
    subtitle: {
      color: guide.color.textMuted,
      fontFamily: guide.font.medium,
      textAlign: "center",
    },
    card: {
      marginVertical: guide.space.page,
    },
    firstAction: {
      marginBottom: guide.space.md,
    },
  }
})
