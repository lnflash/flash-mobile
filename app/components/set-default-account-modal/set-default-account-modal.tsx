import React from "react"
import Modal from "react-native-modal"
import { ScrollView, View, TouchableOpacity } from "react-native"
import { StackNavigationProp } from "@react-navigation/stack"
import { Icon, makeStyles, Text } from "@rneui/themed"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// hooks
import { useBreez } from "@app/hooks"
import { useApolloClient } from "@apollo/client"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useNavigation } from "@react-navigation/native"
import {
  useAccountUpdateDefaultWalletIdMutation,
  useSetDefaultAccountModalQuery,
} from "@app/graphql/generated"
import { usePersistentStateContext } from "@app/store/persistent-state"

// utils
import { getCashWallet } from "@app/graphql/wallets-utils"
import { setHasPromptedSetDefaultAccount } from "@app/graphql/client-only-query"

// assets
import { CashCoin, BitcoinCoin } from "@app/components/style-guide/coins"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

export type Props = {
  isVisible: boolean
  toggleModal: () => void
}

export const SetDefaultAccountModal = ({ isVisible, toggleModal }: Props) => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList, "Primary">>()
  const client = useApolloClient()
  const styles = useStyles()
  const guide = useStyleGuide()
  const { LL } = useI18nContext()
  const { btcWallet } = useBreez()
  const { updateState } = usePersistentStateContext()
  const [updateDefaultWalletId] = useAccountUpdateDefaultWalletIdMutation()

  const { data } = useSetDefaultAccountModalQuery({
    fetchPolicy: "cache-only",
  })
  const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)

  const onPressHandler = async (currency: string) => {
    let defaultWallet = usdWallet
    if (currency === "BTC") {
      defaultWallet = btcWallet
    }
    if (defaultWallet?.id) {
      await updateDefaultWalletId({
        variables: { input: { walletId: defaultWallet.id } },
      })
    }
    updateState((state: any) => {
      if (state)
        return {
          ...state,
          defaultWallet,
          serverDefaultIsCash: defaultWallet?.id === usdWallet?.id,
        }
      return undefined
    })
    setHasPromptedSetDefaultAccount(client)
    toggleModal()
    navigation.navigate("receiveBitcoin")
  }

  return (
    <View>
      <Modal
        isVisible={isVisible}
        backdropOpacity={1}
        backdropColor={guide.sheet.scrim}
        onBackButtonPress={toggleModal}
        backdropTransitionOutTiming={0}
        avoidKeyboard={true}
      >
        <Surface look={guide.sheet.surface} style={styles.container}>
          <ScrollView contentContainerStyle={styles.content} bounces={false}>
            <TouchableOpacity
              style={styles.closeIcon}
              onPress={toggleModal}
              accessibilityRole="button"
              accessibilityLabel={LL.common.close()}
            >
              <Icon
                name="close"
                size={guide.size.icon.header}
                type="ionicon"
                color={guide.color.text}
              />
            </TouchableOpacity>
            <Text type="h1" bold style={styles.title}>
              {LL.SetAccountModal.title()}
            </Text>
            <Text type={"p1"} style={styles.description}>
              {LL.SetAccountModal.description()}
            </Text>
            <View style={styles.modalActionsContainer}>
              <TouchableOpacity
                style={styles.button}
                onPress={() => onPressHandler("USD")}
                accessibilityRole="button"
              >
                <CashCoin size={guide.size.coinSelected} />
                <View style={styles.buttonText}>
                  <Text style={styles.name}>{LL.common.stablesatsUsd()}</Text>
                  <Text type="p3" style={styles.hint}>
                    {LL.SetAccountModal.stablesatsTag()}
                  </Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.button}
                onPress={() => onPressHandler("BTC")}
                accessibilityRole="button"
              >
                <BitcoinCoin size={guide.size.coinSelected} />
                <View style={styles.buttonText}>
                  <Text style={styles.name}>{LL.common.bitcoin()}</Text>
                  <Text type="p3" style={styles.hint}>
                    {LL.SetAccountModal.bitcoinTag()}
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </Surface>
      </Modal>
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const guide = styleGuideFor(mode)
  return {
    container: { maxHeight: "90%" },
    content: { padding: guide.space.page },
    closeIcon: {
      alignSelf: "flex-end",
      height: guide.size.headerButton,
      width: guide.size.headerButton,
      justifyContent: "center",
      alignItems: "center",
    },
    title: {
      fontFamily: guide.font.semibold,
      fontWeight: "normal",
      color: guide.color.text,
      marginBottom: guide.space.sm,
    },
    description: { color: guide.color.textMuted },
    modalActionsContainer: { gap: guide.space.sm, marginTop: guide.space.xl },
    button: {
      minHeight: guide.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      gap: guide.space.lg,
      padding: guide.space.xl,
      borderRadius: guide.space.xl,
      backgroundColor: guide.row.avatarFill,
      borderWidth: 1,
      borderColor: guide.row.avatarBorder,
    },
    buttonText: { flex: 1 },
    name: {
      color: guide.color.text,
      fontFamily: guide.font.semibold,
      fontWeight: "normal",
      fontSize: guide.type.button.size,
    },
    hint: { color: guide.color.textMuted },
  }
})
