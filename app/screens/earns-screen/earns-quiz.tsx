/* eslint-disable react-native/no-inline-styles */
import { Button } from "@rneui/base"
import * as React from "react"
import { useEffect, useState } from "react"
import { Text, View } from "react-native"
import { ScrollView, TouchableWithoutFeedback } from "react-native-gesture-handler"
import Modal from "react-native-modal"
import { SafeAreaView } from "react-native-safe-area-context"
import Icon from "react-native-vector-icons/Ionicons"

import { gql } from "@apollo/client"
import { useQuizCompletedMutation } from "@app/graphql/generated"
import { getErrorMessages } from "@app/graphql/utils"
import { useModalInsetStyle } from "@app/hooks/use-modal-insets"
import { useI18nContext } from "@app/i18n/i18n-react"
import { toastShow } from "@app/utils/toast"
import { RouteProp, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { CloseCross } from "../../components/close-cross"
import { Screen } from "../../components/screen"
import { statusBarTintFor } from "@app/utils/status-bar-tint"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

/**
 * What sits under the status bar while the answer sheet is open: the sheet's
 * backdrop, `black` at `backdropOpacity` 0.7, over `_lighterGrey` #E6EBEf.
 * 0.3 × #E6EBEf ≈ #454647. Named so the tint keeps going through
 * `statusBarTintFor` rather than being hand-picked for this one state.
 */
const QUIZ_SCRIM_FIELD = "#454647"
import type { RootStackParamList } from "../../navigation/stack-param-lists"
import { shuffle } from "../../utils/helper"
import { sleep } from "../../utils/sleep"
import { SVGs } from "./earn-svg-factory"
import { augmentCardWithGqlData, getQuizQuestionsContent } from "./earns-utils"
import { useQuizServer } from "../earns-map-screen/use-quiz-server"
import { makeStyles, useTheme } from "@rneui/themed"

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  const radius = sg.sheet.surface.radius
  return {
    answersView: {
      flex: 1,
      marginHorizontal: 48,
      marginTop: 6,
    },

    bottomContainer: {
      alignItems: "center",
      paddingTop: 0,
    },

    bottomSurface: {
      width: "100%",
    },

    bottomContent: {
      alignItems: "center",
      paddingVertical: sg.space.lg,
      paddingHorizontal: sg.space.page,
    },

    buttonStyle: {
      backgroundColor: sg.color.accent,
      borderRadius: sg.primaryButton.surface.radius,
      width: 224,
    },

    completedTitleStyle: {
      color: sg.color.accentText,
      fontSize: sg.type.button.size,
      fontFamily: sg.font.semibold,
    },

    correctAnswerText: {
      color: sg.color.accentText,
      fontSize: sg.type.label.size,
      fontFamily: sg.font.regular,
      marginLeft: sg.space.lg,
    },

    incorrectAnswerText: {
      color: sg.nameCard.danger,
      fontSize: sg.type.label.size,
      fontFamily: sg.font.regular,
      marginLeft: sg.space.lg,
    },

    keepDiggingContainerStyle: {
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 24,
      marginTop: 18,
      minHeight: 48,
    },

    modalBackground: {
      alignItems: "center",
      backgroundColor: sg.color.page,
      borderTopLeftRadius: radius,
      borderTopRightRadius: radius,
      justifyContent: "flex-end",
      minHeight: 630,
      overflow: "hidden",
    },

    sheet: {
      width: "100%",
      flexGrow: 1,
    },

    sheetContent: {
      flexGrow: 1,
    },

    quizButtonContainerStyle: {
      marginVertical: 12,
      width: 48,
    },

    quizButtonStyle: {
      backgroundColor: sg.row.avatarFill,
      borderRadius: 32,
      padding: 12,
    },

    quizButtonTitleStyle: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
    },

    quizCorrectButtonStyle: {
      backgroundColor: sg.color.accent,
      borderRadius: 32,
      padding: 12,
    },

    quizCorrectButtonTitle: {
      color: sg.color.accentOnFill,
      fontFamily: sg.font.bold,
    },

    quizTextAnswer: {
      color: sg.color.text,
      textAlign: "left",
      width: "100%",
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
    },

    quizTextContainerStyle: {
      alignItems: "flex-start",
      marginLeft: 12,
      marginRight: 36,
    },

    quizWrongButtonStyle: {
      backgroundColor: sg.nameCard.danger,
      borderRadius: 32,
      padding: 12,
    },

    quizWrongButtonTitle: {
      color: sg.color.accentOnFill,
      fontFamily: sg.font.bold,
    },

    svgContainer: {
      alignItems: "center",
      paddingVertical: sg.space.xl,
    },

    textPanel: {
      padding: sg.space.page,
      gap: sg.space.lg,
    },

    text: {
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.button.size,
    },

    textContainer: {
      marginHorizontal: 24,
      paddingBottom: 48,
    },

    textEarn: {
      color: sg.color.text,
      fontSize: sg.type.label.size,
      fontFamily: sg.font.semibold,
      fontVariant: ["tabular-nums"],
    },

    title: {
      color: sg.color.text,
      fontSize: sg.type.balanceFraction.size,
      letterSpacing: sg.type.balanceFraction.tracking,
      fontFamily: sg.font.bold,
      paddingBottom: 12,
    },

    titleStyle: {
      color: sg.color.accentOnFill,
      fontSize: sg.type.button.size,
      fontFamily: sg.font.bold,
    },
  }
})

const mappingLetter = { 0: "A", 1: "B", 2: "C" }

type Props = {
  route: RouteProp<RootStackParamList, "earnsQuiz">
}

gql`
  mutation quizCompleted($input: QuizCompletedInput!) {
    quizCompleted(input: $input) {
      errors {
        message
      }
      quiz {
        id
        completed
      }
    }
  }
`

export const EarnQuiz = ({ route }: Props) => {
  const {
    theme: { colors },
  } = useTheme()
  const sg = useStyleGuide()
  const styles = useStyles()
  const sheetInsetStyle = useModalInsetStyle(styles.modalBackground)

  const { LL } = useI18nContext()
  const quizQuestionsContent = getQuizQuestionsContent({ LL })
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, "earnsQuiz">>()

  const [permutation] = useState<ZeroTo2[]>(shuffle([0, 1, 2]))

  const { quizServerData } = useQuizServer()

  const { id } = route.params

  const allCards = React.useMemo(
    () => quizQuestionsContent.map((item) => item.content).flatMap((item) => item),
    [quizQuestionsContent],
  )

  const cardNoMetadata = React.useMemo(
    () => allCards.find((item) => item.id === id),
    [allCards, id],
  )

  if (!cardNoMetadata) {
    // should never happen
    throw new Error("card not found")
  }

  const card = augmentCardWithGqlData({ card: cardNoMetadata, quizServerData })
  const { title, text, amount, answers, feedback, question, completed } = card

  const [quizCompleted] = useQuizCompletedMutation()
  const [quizVisible, setQuizVisible] = useState(false)
  const [recordedAnswer, setRecordedAnswer] = useState<number[]>([])

  const addRecordedAnswer = (value: number) => {
    setRecordedAnswer([...recordedAnswer, value])
  }

  const answersShuffled: Array<React.ReactNode> = []

  useEffect(() => {
    ;(async () => {
      if (recordedAnswer.indexOf(0) !== -1) {
        const { data } = await quizCompleted({
          variables: { input: { id } },
        })
        if (data?.quizCompleted?.errors?.length) {
          // FIXME: message is hidden by the modal
          toastShow({
            message: getErrorMessages(data.quizCompleted.errors),
          })
        }
      }
    })()
  }, [recordedAnswer, id, quizCompleted])

  const close = async () => {
    if (quizVisible) {
      setQuizVisible(false)
      await sleep(100)
    }
    navigation.goBack()
  }

  type ZeroTo2 = 0 | 1 | 2

  const buttonStyleHelper = (i: ZeroTo2) => {
    return recordedAnswer.indexOf(i) === -1
      ? styles.quizButtonStyle
      : i === 0
      ? styles.quizCorrectButtonStyle
      : styles.quizWrongButtonStyle
  }

  const buttonTitleStyleHelper = (i: ZeroTo2) => {
    return recordedAnswer.indexOf(i) === -1
      ? styles.quizButtonTitleStyle
      : i === 0
      ? styles.quizCorrectButtonTitle
      : styles.quizWrongButtonTitle
  }

  let j: ZeroTo2 = 0
  permutation.forEach((i) => {
    answersShuffled.push(
      <View key={i} style={{ width: "100%" }}>
        <View style={{ flexDirection: "row", alignItems: "center", width: "100%" }}>
          <Button
            title={mappingLetter[j]}
            buttonStyle={buttonStyleHelper(i)}
            disabledStyle={buttonStyleHelper(i)}
            titleStyle={buttonTitleStyleHelper(i)}
            disabledTitleStyle={buttonTitleStyleHelper(i)}
            containerStyle={styles.quizButtonContainerStyle}
            onPress={() => addRecordedAnswer(i)}
            disabled={recordedAnswer.indexOf(0) !== -1}
          />
          <Button
            title={answers[i]}
            titleStyle={styles.quizTextAnswer}
            disabledTitleStyle={styles.quizTextAnswer}
            containerStyle={styles.quizTextContainerStyle}
            // disabledStyle={styles.quizTextContainerStyle}
            type="clear"
            onPress={() => addRecordedAnswer(i)}
            disabled={recordedAnswer.indexOf(0) !== -1}
          />
        </View>
        {recordedAnswer.length > 0 &&
        recordedAnswer.indexOf(i) === recordedAnswer.length - 1 ? (
          <Text style={i === 0 ? styles.correctAnswerText : styles.incorrectAnswerText}>
            {feedback[i]}
          </Text>
        ) : null}
      </View>,
    )
    j = (j + 1) as ZeroTo2
  })

  return (
    // _lighterGrey (#E6EBEf) is a full-bleed field in both themes, so the tint
    // comes from the field, not from the theme mode (ENG-609). With the answer
    // sheet open the field is the sheet's backdrop instead: coverScreen={false}
    // renders it inside this Screen, so on an edge-to-edge window it covers the
    // status-bar strip too, and the tint has to flip with it.
    <Screen
      backgroundColor={colors._lighterGrey}
      unsafe
      statusBar={statusBarTintFor(quizVisible ? QUIZ_SCRIM_FIELD : colors._lighterGrey)}
    >
      <Modal
        style={{ marginHorizontal: 0, marginBottom: 0, flexGrow: 1 }}
        // Quiz card is bottom-pinned via a flex spacer; the broken Fabric modal
        // host on Android (see #545) wrongly measures it off-screen. Render inline.
        coverScreen={false}
        isVisible={quizVisible}
        swipeDirection={quizVisible ? ["down"] : ["up"]}
        onSwipeComplete={() => setQuizVisible(false)}
        swipeThreshold={50}
        propagateSwipe
      >
        {/* TODO: expand automatically */}
        <View style={{ flexShrink: 1 }}>
          <TouchableWithoutFeedback onPress={() => setQuizVisible(false)}>
            <View style={{ height: "100%", width: "100%" }} />
          </TouchableWithoutFeedback>
        </View>
        <View style={[styles.modalBackground, sheetInsetStyle]}>
          <Surface
            look={sg.sheet.surface}
            style={styles.sheet}
            contentStyle={styles.sheetContent}
          >
            <View style={{ height: 14 }}>
              <Icon
                name="remove"
                size={72}
                color={sg.color.textMuted}
                style={{ height: 40, top: -30 }}
              />
            </View>
            <View style={styles.answersView}>
              <Text style={styles.title}>{question ?? title}</Text>
              {answersShuffled}
            </View>
            <View>
              {recordedAnswer.indexOf(0) === -1 ? null : (
                <Button
                  title={LL.EarnScreen.keepDigging()}
                  type="outline"
                  onPress={async () => close()}
                  containerStyle={styles.keepDiggingContainerStyle}
                  buttonStyle={styles.buttonStyle}
                  titleStyle={styles.titleStyle}
                />
              )}
            </View>
          </Surface>
        </View>
      </Modal>
      <SafeAreaView style={{ flex: 1, paddingBottom: 0 }}>
        <ScrollView persistentScrollbar showsVerticalScrollIndicator bounces>
          <View style={styles.svgContainer}>{SVGs({ name: id, theme: "dark" })}</View>
          <View style={styles.textContainer}>
            <Surface look={sg.list.surface} contentStyle={styles.textPanel}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.text}>{text}</Text>
            </Surface>
          </View>
        </ScrollView>
      </SafeAreaView>
      <CloseCross onPress={async () => close()} color={sg.color.text} />
      <SafeAreaView style={styles.bottomContainer}>
        <Surface
          look={sg.sheet.surface}
          style={styles.bottomSurface}
          contentStyle={styles.bottomContent}
        >
          {(completed && (
            <>
              <Text style={styles.textEarn}>
                {LL.EarnScreen.quizComplete({ amount })}
              </Text>
              <Button
                title={LL.EarnScreen.reviewQuiz()}
                type="clear"
                titleStyle={styles.completedTitleStyle}
                onPress={() => setQuizVisible(true)}
              />
            </>
          )) || (
            <Button
              title={LL.EarnScreen.earnSats({
                formattedNumber: amount,
              })}
              buttonStyle={styles.buttonStyle}
              titleStyle={styles.titleStyle}
              onPress={() => setQuizVisible(true)}
            />
          )}
        </Surface>
      </SafeAreaView>
    </Screen>
  )
}
