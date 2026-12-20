import { useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useEffect, useState } from "react"
import styled from "styled-components/native"
import { FlatList, StyleSheet } from "react-native"
import { StackScreenProps } from "@react-navigation/stack"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import * as Keychain from "react-native-keychain"
import { Text } from "@rneui/themed"

// components
import { PrimaryBtn } from "@app/components/buttons"

import { usePersistentStateContext } from "@app/store/persistent-state"
import { toastShow } from "@app/utils/toast"

import { isWordAt, pickPositions, shuffled } from "./verify-words"

type Props = StackScreenProps<RootStackParamList, "BackupVerify">

/** A word on the grid, and the position it answered once it was tapped. */
type GridWord = {
  /** The word's place on the grid, which is what tells two equal words apart. */
  id: number
  word: string
  /** The 1-based position this tap answered. */
  answered?: number
  right?: boolean
}

const BackupVerify: React.FC<Props> = ({ navigation }) => {
  const bottom = useSafeAreaInsets().bottom
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const { updateState } = usePersistentStateContext()

  const [phrase, setPhrase] = useState<string[]>([])
  const [grid, setGrid] = useState<GridWord[]>([])
  // The positions asked for, and how many of them have been answered.
  const [positions, setPositions] = useState<number[]>([])
  const [answered, setAnswered] = useState(0)
  const [wrong, setWrong] = useState(false)

  const deal = (words: string[]) => {
    setGrid(shuffled(words).map((word, id) => ({ id, word })))
    setPositions(pickPositions(words.length))
    setAnswered(0)
    setWrong(false)
  }

  useEffect(() => {
    let left = false
    Keychain.getInternetCredentials("mnemonic_key")
      .then((credentials) => {
        if (left) return
        // No phrase to check: there is nothing to show, so leave the check.
        if (!credentials) return navigation.goBack()
        const words = credentials.password.split(" ")
        setPhrase(words)
        return deal(words)
      })
      .catch(() => {
        if (!left) navigation.goBack()
      })
    return () => {
      left = true
    }
  }, [])

  const done = positions.length > 0 && answered === positions.length && !wrong

  // The last right word is the last tap: the backup is recorded and the check
  // returns to the options by itself, with a note that it is done.
  useEffect(() => {
    if (!done) return
    updateState((state) => (state ? { ...state, backedUpBtcWallet: true } : undefined))
    toastShow({
      type: "success",
      message: (translations) => translations.BackupVerify.correctTitle(),
      currentTranslation: LL,
    })
    navigation.navigate("BackupOptions")
    // Once, when the last word is right.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done])

  const asked = positions[answered]

  const onSelect = (item: GridWord) => {
    if (asked === undefined) return
    const right = isWordAt(phrase, asked, item.word)
    setGrid((words) =>
      words.map((el) => (el.id === item.id ? { ...el, answered: asked + 1, right } : el)),
    )
    if (right) setAnswered(answered + 1)
    else setWrong(true)
  }

  const renderItemHandler = ({ item, index }: { item: GridWord; index: number }) => {
    const marker =
      item.right === undefined
        ? { backgroundColor: guide.row.avatarFill, color: guide.color.textMuted }
        : item.right
        ? { backgroundColor: guide.color.accent, color: guide.color.accentOnFill }
        : {
            backgroundColor: guide.nameCard.field.errorSoft,
            color: guide.nameCard.address.errorName,
          }
    return (
      <SeedPhrase
        onPress={() => onSelect(item)}
        disabled={wrong || done || item.right !== undefined}
        accessibilityRole="button"
        accessibilityLabel={item.word}
        testID={`backup-verify-word-${item.id}`}
        style={{ backgroundColor: guide.row.avatarFill }}
        marginRight={index % 2 === 0}
      >
        <SeedPhraseNum
          style={{
            borderRightColor: guide.nameCard.field.idleBorder,
            backgroundColor: marker.backgroundColor,
          }}
        >
          <Text
            type="p1"
            bold
            style={{ color: marker.color, fontVariant: ["tabular-nums"] }}
          >
            {item.answered ?? ""}
          </Text>
        </SeedPhraseNum>
        <SeedPhraseText>
          <Text
            type="p1"
            bold
            style={{ color: guide.color.text, fontFamily: guide.font.semibold }}
          >
            {item.word}
          </Text>
        </SeedPhraseText>
      </SeedPhrase>
    )
  }

  // The position asked for, or the one the wrong tap was answering.
  const position = (asked ?? positions[positions.length - 1] ?? 0) + 1

  return (
    <Wrapper style={{ backgroundColor: guide.color.page }}>
      <Container>
        <Text
          type="h01"
          bold
          style={layout.centered}
          accessibilityLiveRegion="polite"
          testID="backup-verify-title"
        >
          {wrong
            ? LL.BackupVerify.wrongWord({ position })
            : LL.BackupVerify.tapWord({ position })}
        </Text>
        <Text
          type="p1"
          color={guide.color.textMuted}
          style={layout.centered}
          testID="backup-verify-progress"
        >
          {LL.BackupVerify.progress({
            done: Math.min(answered + 1, positions.length),
            total: positions.length,
          })}
        </Text>
        <FlatList
          data={grid}
          keyExtractor={(item) => String(item.id)}
          numColumns={2}
          renderItem={renderItemHandler}
          columnWrapperStyle={layout.pair}
          scrollEnabled
          style={layout.grid}
        />
      </Container>
      {wrong && (
        <ButtonsWrapper>
          <PrimaryBtn
            label={LL.BackupVerify.tryAgain()}
            onPress={() => deal(phrase)}
            btnStyle={{ marginBottom: bottom || 10 }}
          />
        </ButtonsWrapper>
      )}
    </Wrapper>
  )
}

const layout = StyleSheet.create({
  centered: { textAlign: "center" },
  pair: { justifyContent: "space-between" },
  grid: { marginVertical: 20 },
})

export default BackupVerify

const Wrapper = styled.View`
  flex: 1;
  justify-content: space-between;
`

const Container = styled.View`
  flex: 1;
  min-height: 0;
  row-gap: 10px;
  padding-horizontal: 20px;
`

const SeedPhrase = styled.TouchableOpacity<{ marginRight: boolean }>`
  flex: 1;
  flex-direction: row;
  align-items: center;
  border-radius: 20px;
  margin-bottom: 10px;
  margin-right: ${({ marginRight }) => (marginRight ? 15 : 0)}px;
  overflow: hidden;
`
const SeedPhraseNum = styled.View`
  width: 50px;
  height: 100%;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  border-right-width: 2px;
  padding-left: 5px;
`

const SeedPhraseText = styled.View`
  flex: 1;
  padding-horizontal: 12px;
  padding-vertical: 14px;
`

const ButtonsWrapper = styled.View`
  padding-top: 10px;
  padding-horizontal: 20px;
`
