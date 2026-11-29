import { RouteProp, useIsFocused, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import * as React from "react"
import { useState } from "react"
import { Dimensions, Pressable, Text, View, Alert } from "react-native"
import { TouchableOpacity } from "react-native-gesture-handler"
import Carousel from "react-native-reanimated-carousel"

import { PaginationItem } from "@app/components/pagination"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { Surface } from "@app/components/style-guide/surface"
import { useLevel } from "@app/graphql/level-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useSharedValue } from "react-native-reanimated"
import { Screen } from "../../components/screen"
import { statusBarTintFor } from "@app/utils/status-bar-tint"
import type { RootStackParamList } from "../../navigation/stack-param-lists"
import { useQuizServer } from "../earns-map-screen/use-quiz-server"
import { SVGs } from "./earn-svg-factory"
import {
  augmentCardWithGqlData,
  getCardsFromSection,
  getQuizQuestionsContent,
} from "./earns-utils"
import { makeStyles, useTheme } from "@rneui/themed"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

const { width: screenWidth } = Dimensions.get("window")

export type QuizQuestion = {
  id: string
  title: string
  text: string
  question: string
  answers: string[]
  feedback: string[]
  amount: number
  completed: boolean
}

export type QuizQuestionContent = Omit<QuizQuestion, "amount" | "completed">

export type QuizQuestionForSectionScreen = QuizQuestion & {
  enabled: boolean
  nonEnabledMessage: string
}

export type QuizSectionContent = {
  section: {
    id: string
    title: string
  }
  content: QuizQuestionContent[]
}

const svgWidth = screenWidth

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    container: {
      alignItems: "center",
      flex: 1,
      width: "100%",
      backgroundColor: sg.color.page,
    },

    item: {
      width: svgWidth,
    },

    itemContent: {
      paddingBottom: sg.space.xxl,
    },

    itemTitle: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.button.size,
      height: 72,
      marginHorizontal: 24,
      textAlign: "center",
    },

    svgContainer: { paddingVertical: sg.space.lg },

    press: {
      marginHorizontal: 60,
      marginVertical: 32,
    },

    pressed: {
      opacity: 0.85,
    },

    buttonSurface: {
      minHeight: sg.size.cardPillHeight,
    },

    buttonContent: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: sg.space.sm,
      paddingHorizontal: sg.space.page,
    },

    unlock: {
      alignSelf: "center",
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      textAlign: "center",
      paddingHorizontal: sg.space.page,
    },

    unlockQuestion: {
      alignSelf: "center",
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      paddingTop: sg.space.xxl,
      paddingHorizontal: sg.space.page,
    },
    paginationContainer: {
      flexDirection: "row",
      justifyContent: "space-between",
      width: 100,
      alignSelf: "center",
      position: "absolute",
      bottom: 40,
    },
  }
})

const convertToQuizQuestionForSectionScreen = (
  cards: QuizQuestion[],
): QuizQuestionForSectionScreen[] => {
  let allPreviousFulfilled = true
  let nonEnabledMessage = ""

  return cards.map((card) => {
    const newCard = { ...card, enabled: allPreviousFulfilled, nonEnabledMessage }

    if (!newCard.completed && allPreviousFulfilled) {
      allPreviousFulfilled = false
      nonEnabledMessage = newCard.title
    }

    return newCard
  })
}

type Props = {
  route: RouteProp<RootStackParamList, "earnsSection">
}

export const EarnSection = ({ route }: Props) => {
  const {
    theme: { colors },
  } = useTheme()
  const sg = useStyleGuide()
  const styles = useStyles()

  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, "earnsSection">>()

  const { isAtLeastLevelOne } = useLevel()

  const { LL } = useI18nContext()
  const quizQuestionsContent = getQuizQuestionsContent({ LL })

  const { quizServerData } = useQuizServer()

  const section = route.params.section
  const cardsOnSection = getCardsFromSection({
    section,
    quizQuestionsContent,
  })

  const cards: QuizQuestionForSectionScreen[] = convertToQuizQuestionForSectionScreen(
    cardsOnSection.map((card) => augmentCardWithGqlData({ card, quizServerData })),
  )

  const itemIndex = cards.findIndex((item) => !item.completed)
  const [firstItem] = useState(itemIndex >= 0 ? itemIndex : 0)
  const progressValue = useSharedValue<number>(0)

  const isCompleted = cards.every((item) => item.completed)
  const [initialIsCompleted] = useState(isCompleted)

  const sectionTitle = LL.EarnScreen.earnSections[section].title()

  const isFocused = useIsFocused()

  if (initialIsCompleted === false && isCompleted && isFocused) {
    navigation.navigate("sectionCompleted", {
      amount: cards.reduce((acc, item) => item.amount + acc, 0),
      sectionTitle,
    })
  }

  React.useEffect(() => {
    navigation.setOptions({ title: sectionTitle })
  }, [navigation, sectionTitle])

  const open = async (id: string) => {
    if (!isAtLeastLevelOne) {
      Alert.alert(LL.EarnScreen.registerTitle(), LL.EarnScreen.registerContent(), [
        {
          text: LL.common.cancel(),
          onPress: () => console.log("Cancel Pressed"),
          style: "cancel",
        },
        { text: "OK", onPress: () => navigation.navigate("phoneFlow") },
      ])
      return
    }

    navigation.navigate("earnsQuiz", { id })
  }

  const CardItem = ({ item }: { item: QuizQuestionForSectionScreen }) => {
    return (
      <>
        <View style={styles.item}>
          <Surface look={sg.list.surface} contentStyle={styles.itemContent}>
            <TouchableOpacity
              onPress={() => open(item.id)}
              activeOpacity={0.9}
              disabled={!item.enabled}
            >
              <View style={styles.svgContainer}>
                {SVGs({ name: item.id, width: svgWidth })}
              </View>
            </TouchableOpacity>
            <View>
              <Text style={styles.itemTitle} numberOfLines={3}>
                {item.title}
              </Text>
              <Pressable
                onPress={() => open(item.id)}
                disabled={!item.enabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: !item.enabled }}
                style={({ pressed }) => [
                  styles.press,
                  pressed && styles.pressed,
                  !item.enabled && { opacity: sg.disabledOpacity },
                ]}
              >
                <Surface
                  look={
                    item.completed ? sg.secondaryButton.surface : sg.primaryButton.surface
                  }
                  style={styles.buttonSurface}
                  contentStyle={styles.buttonContent}
                >
                  {item.completed && (
                    <SgIcon
                      name="check"
                      size={sg.size.icon.more}
                      look={{
                        color: sg.color.accentText,
                        strokeWidth: sg.secondaryButton.icon.strokeWidth,
                      }}
                    />
                  )}
                  <Text
                    numberOfLines={1}
                    style={{
                      color: item.completed ? sg.color.accentText : sg.primaryButton.text,
                      fontFamily: sg.font[sg.primaryButton.weight],
                      fontSize: sg.type.button.size,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {item.completed
                      ? LL.EarnScreen.satsEarned({ formattedNumber: item.amount })
                      : LL.EarnScreen.earnSats({ formattedNumber: item.amount })}
                  </Text>
                </Surface>
              </Pressable>
            </View>
          </Surface>
        </View>
        {!item.enabled && (
          <>
            <Text style={styles.unlockQuestion}>{LL.EarnScreen.unlockQuestion()}</Text>
            <Text style={styles.unlock}>{item.nonEnabledMessage}</Text>
          </>
        )}
      </>
    )
  }

  return (
    // Same as earns-map-screen: the declaration predates ENG-609 wiring the
    // prop. _gold is #fff200 in both themes, where white icons are 1.1:1 and
    // invisible, so the tint comes from the field rather than from the theme.
    <Screen backgroundColor={colors._gold} statusBar={statusBarTintFor(colors._gold)}>
      <View style={styles.container}>
        <Carousel
          data={cards}
          renderItem={CardItem}
          width={screenWidth}
          mode="parallax"
          defaultIndex={firstItem}
          loop={false}
          modeConfig={{
            parallaxScrollingScale: 0.82,
            parallaxScrollingOffset: 80,
          }}
          onProgressChange={(_, absoluteProgress) =>
            (progressValue.value = absoluteProgress)
          }
        />
        {Boolean(progressValue) && (
          <View style={styles.paginationContainer}>
            {cards.map((_, index) => {
              return (
                <PaginationItem
                  backgroundColor={sg.color.textMuted}
                  animValue={progressValue}
                  index={index}
                  key={index}
                  length={cards.length}
                />
              )
            })}
          </View>
        )}
      </View>
    </Screen>
  )
}
