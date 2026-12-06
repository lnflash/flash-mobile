import { useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useRef, useState } from "react"
import styled from "styled-components/native"
import { Alert, FlatList, StyleSheet, TextInput } from "react-native"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import * as Keychain from "react-native-keychain"
import * as bip39 from "bip39"
import { KeyboardAwareScrollView } from "react-native-keyboard-aware-scroll-view"

// components
import { PrimaryBtn } from "@app/components/buttons"
import { Loading } from "@app/contexts/ActivityIndicatorContext"

// hooks
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useCreateAccount } from "@app/hooks/useCreateAccount"
import { Text } from "@rneui/themed"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { useAppConfig } from "@app/hooks/use-app-config"

// utils
import { disconnectToSDK, initializeBreezSDK } from "@app/utils/breez-sdk"

type Props = StackScreenProps<RootStackParamList, "ImportWallet">

const KEYCHAIN_MNEMONIC_KEY = "mnemonic_key"

const ImportWallet: React.FC<Props> = ({ navigation, route }) => {
  const insideApp = route.params?.insideApp
  const bottom = useSafeAreaInsets().bottom
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const { updateState } = usePersistentStateContext()
  const { appConfig } = useAppConfig()
  const { createDeviceAccountAndLogin } = useCreateAccount()

  const inputRef = useRef<TextInput[]>([])
  const [inputSeedPhrase, setInputSeedPhrase] = useState(Array(12).fill(""))
  const [loading, setLoading] = useState(false)

  const onComplete = async () => {
    setLoading(true)
    updateStateHandler(false)
    const mnemonicKey = inputSeedPhrase.join(" ").toLowerCase()
    const res = bip39.validateMnemonic(mnemonicKey)
    if (res) {
      if (insideApp) {
        await disconnectToSDK()
        await Keychain.setInternetCredentials(
          KEYCHAIN_MNEMONIC_KEY,
          KEYCHAIN_MNEMONIC_KEY,
          mnemonicKey,
        )
        await initializeBreezSDK()
        updateStateHandler(true)
        setLoading(false)
        navigation.reset({ index: 0, routes: [{ name: "Primary" }] })
      } else {
        // const token: any = await createDeviceAccountAndLogin()
        // if (route.params?.onComplete) {
        //   route.params?.onComplete(token)
        // }
      }
    } else {
      setLoading(false)
      Alert.alert("Invalid recovery phrase")
    }
  }

  const updateStateHandler = (isAdvanceMode: boolean) => {
    updateState((state: any) => {
      if (state)
        return {
          ...state,
          btcTransactions: [],
          breezBalance: undefined,
          btcBalance: undefined,
          convertedBtcBalance: undefined,
          isAdvanceMode,
        }
      return undefined
    })
  }

  const renderItemHandler = ({ index }: { index: number }) => {
    return (
      <SeedPhrase style={{ backgroundColor: guide.row.avatarFill }}>
        <SeedPhraseNum style={{ borderRightColor: guide.nameCard.field.idleBorder }}>
          <Text
            type="p1"
            bold
            style={{ color: guide.color.textMuted, fontVariant: ["tabular-nums"] }}
          >
            {index + 1}
          </Text>
        </SeedPhraseNum>
        <SeedPhraseText>
          <Input
            // @ts-ignore
            ref={(el: TextInput) => (inputRef.current[index] = el)}
            value={inputSeedPhrase[index]}
            autoCapitalize="none"
            blurOnSubmit={false}
            onChangeText={(text) => {
              const updatedInput = [...inputSeedPhrase]
              updatedInput[index] = text
              setInputSeedPhrase(updatedInput)
            }}
            onSubmitEditing={() => {
              if (index === 11) {
                inputRef.current[index].blur()
              } else {
                inputRef.current[index + 1].focus()
              }
            }}
            returnKeyType={index === 11 ? "done" : "next"}
            style={{ color: guide.color.text, fontFamily: guide.font.regular }}
          />
        </SeedPhraseText>
      </SeedPhrase>
    )
  }

  const disabled = inputSeedPhrase.findIndex((el) => el === "") !== -1

  return (
    <Wrapper style={{ backgroundColor: guide.color.page }}>
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "space-between" }}
        enableOnAndroid
        extraScrollHeight={20}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Container>
          <Text type="h01" bold style={centered.text}>
            {insideApp ? LL.ImportWallet.importTitle() : LL.ImportWallet.title()}
          </Text>
          <Text type="p1" color={guide.color.textMuted} style={centered.text}>
            {LL.ImportWallet.description()}
          </Text>
          <FlatList
            data={inputSeedPhrase}
            numColumns={2}
            renderItem={renderItemHandler}
            columnWrapperStyle={{ justifyContent: "space-between", columnGap: 15 }}
            scrollEnabled={false}
            style={{ marginVertical: 20 }}
          />
        </Container>
        <PrimaryBtn
          label={LL.ImportWallet.complete()}
          disabled={disabled}
          loading={loading}
          onPress={onComplete}
          btnStyle={{ marginBottom: bottom || 10 }}
        />
      </KeyboardAwareScrollView>
      {loading && <Loading />}
    </Wrapper>
  )
}

export default ImportWallet

const Wrapper = styled.View`
  flex: 1;
  justify-content: space-between;
  padding-horizontal: 20px;
`

const Container = styled.View`
  row-gap: 10px;
`

const SeedPhrase = styled.View`
  flex: 1;
  flex-direction: row;
  align-items: center;
  border-radius: 20px;
  margin-bottom: 10px;
  overflow: hidden;
`

const SeedPhraseNum = styled.View<{ selectedInOrder?: boolean }>`
  width: 50px;
  height: 46px;
  align-items: center;
  justify-content: center;
  border-right-width: 2px;
`

const SeedPhraseText = styled.View`
  flex: 1;
  align-items: center;
`

const Input = styled.TextInput`
  width: 100%;
  height: 46px;
  font-size: 18px;
  font-weight: 600;
  font-family: "Inter-Bold";
  padding-horizontal: 5px;
`

const centered = StyleSheet.create({
  text: { textAlign: "center" },
})
