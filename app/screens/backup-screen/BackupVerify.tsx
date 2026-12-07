import { useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useEffect, useState } from "react"
import styled from "styled-components/native"
import { FlatList } from "react-native"
import { StackScreenProps } from "@react-navigation/stack"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import * as Keychain from "react-native-keychain"
import { Text } from "@rneui/themed"

// components
import { PrimaryBtn } from "@app/components/buttons"

type Props = StackScreenProps<RootStackParamList, "BackupVerify">

type ShuffledPhraseType = {
  key: string
  order: number
  selectedInOrder?: boolean
  displayOrder?: number
}

const BackupVerify: React.FC<Props> = ({ navigation }) => {
  const bottom = useSafeAreaInsets().bottom
  const guide = useStyleGuide()
  const { LL } = useI18nContext()

  const [selectOrder, setSelectOrder] = useState(0)
  const [shuffledSeedPhrase, setShuffledSeedPhrase] = useState<ShuffledPhraseType[]>([])

  useEffect(() => {
    getSeedPhrase()
  }, [])

  const getSeedPhrase = async () => {
    const credentials = await Keychain.getInternetCredentials("mnemonic_key")
    if (credentials) {
      const phrases: ShuffledPhraseType[] = credentials.password
        .split(" ")
        .map((el, index) => ({
          key: el,
          order: index,
          selectedInOrder: undefined,
        }))
      shuffleSeedPhrase(phrases)
    }
  }

  const shuffleSeedPhrase = (array: ShuffledPhraseType[]) => {
    let currentIndex = array.length,
      randomIndex

    while (currentIndex > 0) {
      randomIndex = Math.floor(Math.random() * currentIndex)
      currentIndex--
      ;[array[currentIndex], array[randomIndex]] = [
        array[randomIndex],
        array[currentIndex],
      ]
    }
    setSelectOrder(0)
    setShuffledSeedPhrase(
      array.map((el) => ({ ...el, selectedInOrder: undefined, displayOrder: undefined })),
    )
  }

  const onSelect = (item: ShuffledPhraseType, index: number) => {
    const updatedShuffledSeedPhrase = [...shuffledSeedPhrase]
    let updatedSelectOrder = selectOrder

    const expectedItem = shuffledSeedPhrase.find((el) => el.order === selectOrder)
    if (expectedItem && item.key === expectedItem.key) {
      updatedShuffledSeedPhrase[index].selectedInOrder = true
      updatedShuffledSeedPhrase[index].displayOrder = selectOrder + 1
      updatedSelectOrder++
    } else {
      updatedShuffledSeedPhrase[index].selectedInOrder = false
      updatedShuffledSeedPhrase[index].displayOrder = selectOrder + 1
      updatedSelectOrder++
    }

    setShuffledSeedPhrase(updatedShuffledSeedPhrase)
    setSelectOrder(updatedSelectOrder)
  }

  const onContinue = () => {
    navigation.navigate("BackupComplete")
  }

  let wrongSelect = false

  shuffledSeedPhrase.forEach((el) => {
    if (el.selectedInOrder === false) {
      wrongSelect = true
    }
  })

  const renderItemHandler = ({
    item,
    index,
  }: {
    item: ShuffledPhraseType
    index: number
  }) => {
    const marker =
      item.selectedInOrder === undefined
        ? { backgroundColor: guide.row.avatarFill, color: guide.color.textMuted }
        : item.selectedInOrder
        ? { backgroundColor: guide.color.accent, color: guide.color.accentOnFill }
        : {
            backgroundColor: guide.nameCard.field.errorSoft,
            color: guide.nameCard.address.errorName,
          }
    return (
      <SeedPhrase
        onPress={() => onSelect(item, index)}
        disabled={wrongSelect || item.selectedInOrder}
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
            {item.displayOrder ?? ""}
          </Text>
        </SeedPhraseNum>
        <SeedPhraseText>
          <Text
            type="p1"
            bold
            style={{ color: guide.color.text, fontFamily: guide.font.semibold }}
          >
            {item.key}
          </Text>
        </SeedPhraseText>
      </SeedPhrase>
    )
  }

  return (
    <Wrapper style={{ backgroundColor: guide.color.page }}>
      <Container>
        <Text type="h01" bold style={{ textAlign: "center" }}>
          {selectOrder === 12 && !wrongSelect
            ? LL.BackupVerify.correctTitle()
            : wrongSelect
            ? LL.BackupVerify.wrongTitle()
            : LL.BackupVerify.title()}
        </Text>
        <FlatList
          data={shuffledSeedPhrase}
          numColumns={2}
          renderItem={renderItemHandler}
          columnWrapperStyle={{ justifyContent: "space-between" }}
          scrollEnabled
          style={{ marginVertical: 20 }}
        />
      </Container>
      <ButtonsWrapper>
        <PrimaryBtn
          type="outline"
          label={LL.BackupVerify.tryAgain()}
          onPress={() => shuffleSeedPhrase(shuffledSeedPhrase)}
          btnStyle={{ marginBottom: 20 }}
        />
        <PrimaryBtn
          label={LL.BackupVerify.continue()}
          disabled={!(selectOrder === 12 && !wrongSelect)}
          onPress={onContinue}
          btnStyle={{ marginBottom: bottom || 10 }}
        />
      </ButtonsWrapper>
    </Wrapper>
  )
}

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
