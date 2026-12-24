import React, { useState } from "react"
import { Alert, TextInput, View } from "react-native"
import { Text, makeStyles } from "@rneui/themed"
import { NativeStackNavigationProp } from "@react-navigation/native-stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import Modal from "react-native-modal"

// components
import { SettingsButton } from "../../button"
import { GaloyIconButton } from "@app/components/atomic/galoy-icon-button"
import { GaloyPrimaryButton } from "@app/components/atomic/galoy-primary-button"
import { GaloySecondaryButton } from "@app/components/atomic/galoy-secondary-button"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

// hooks
import { useBreez } from "@app/hooks"
import useLogout from "@app/hooks/use-logout"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useNavigation } from "@react-navigation/native"
import useNostrProfile from "@app/hooks/use-nostr-profile"
import { useAccountDeleteContext } from "../account-delete-context"
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { useAccountDeleteMutation, useSettingsScreenQuery } from "@app/graphql/generated"

// utils
import { CONTACT_EMAIL_ADDRESS } from "@app/config"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { hasChatKey, hasUnsavedRecoveryPhrase } from "@app/utils/recovery-phrase"
import {
  toBtcMoneyAmount,
  toSpendableBalance,
  toUsdMoneyAmount,
} from "@app/types/amounts"

export const Delete = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>()
  const styles = useStyles()
  const { LL } = useI18nContext()
  const { btcWallet } = useBreez()
  const sg = useStyleGuide()
  const { cleanUp } = useLogout()
  const { deleteNostrData } = useNostrProfile()
  const { formatMoneyAmount } = useDisplayCurrency()
  const { setAccountIsBeingDeleted } = useAccountDeleteContext()
  const { persistentState } = usePersistentStateContext()

  const [text, setText] = useState("")
  const [modalVisible, setModalVisible] = useState(false)

  const [deleteAccount] = useAccountDeleteMutation({ fetchPolicy: "no-cache" })
  const { data, loading } = useSettingsScreenQuery()

  const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)

  const usdWalletBalance = toUsdMoneyAmount(usdWallet?.balance)
  const btcWalletBalance = toBtcMoneyAmount(btcWallet?.balance)

  let usdBalanceWarning = ""
  let btcBalanceWarning = ""
  let balancePositive = false
  if (usdWalletBalance.amount > 0) {
    // Display-only: floor the balance shown in the warning (#690)
    const balance =
      formatMoneyAmount &&
      formatMoneyAmount({ moneyAmount: toSpendableBalance(usdWalletBalance) })
    usdBalanceWarning = LL.AccountScreen.usdBalanceWarning({ balance })
    balancePositive = true
  }

  if (btcWalletBalance.amount > 0) {
    const balance =
      formatMoneyAmount &&
      formatMoneyAmount({ moneyAmount: toSpendableBalance(btcWalletBalance) })
    btcBalanceWarning = LL.AccountScreen.btcBalanceWarning({ balance })
    balancePositive = true
  }

  const fullMessage = (
    usdBalanceWarning +
    "\n" +
    btcBalanceWarning +
    "\n" +
    LL.support.deleteAccountBalanceWarning()
  ).trim()

  const closeModal = () => {
    setModalVisible(false)
    setText("")
  }

  const deleteAccountAction = async () => {
    // Deleting clears both from this phone, and Flash holds no copy of either.
    const [walletAtRisk, chatKeyAtRisk] = await Promise.all([
      hasUnsavedRecoveryPhrase(persistentState.backedUpBtcWallet),
      hasChatKey(),
    ])
    const warnings = [
      walletAtRisk && LL.support.deleteAccountWalletWarning(),
      chatKeyAtRisk && LL.support.deleteAccountChatKeyWarning(),
      balancePositive && fullMessage,
    ].filter(Boolean)

    if (warnings.length === 0) {
      setModalVisible(true)
      return
    }
    Alert.alert(LL.common.warning(), warnings.join("\n\n"), [
      { text: LL.common.cancel(), style: "cancel" },
      ...(walletAtRisk || chatKeyAtRisk
        ? [
            {
              text: LL.AccountScreen.logoutBackUpFirst(),
              onPress: () =>
                navigation.navigate(
                  walletAtRisk ? "BackupSeedPhrase" : "NostrSettingsScreen",
                ),
            },
          ]
        : []),
      { text: LL.common.yes(), onPress: () => setModalVisible(true) },
    ])
  }

  const deleteUserAccount = async () => {
    try {
      navigation.setOptions({
        headerBackVisible: false, // Hides the native back button
        gestureEnabled: false, // Disables swipe to go back gesture
      })
      setAccountIsBeingDeleted(true)

      const res = await deleteAccount()

      if (res.data?.accountDelete?.success) {
        await deleteNostrData()
        await cleanUp(true)
        setAccountIsBeingDeleted(false)
        navigation.reset({
          index: 0,
          routes: [{ name: "getStarted" }],
        })
        Alert.alert(LL.support.bye(), LL.support.deleteAccountConfirmation(), [
          {
            text: LL.common.ok(),
            onPress: () => {},
          },
        ])
      } else {
        Alert.alert(
          LL.common.error(),
          LL.support.deleteAccountError({ email: CONTACT_EMAIL_ADDRESS }) +
            "\n\n" +
            res.data?.accountDelete?.errors[0].message,
        )
      }
    } catch (err) {
      console.error(err)
      Alert.alert(
        LL.common.error(),
        LL.support.deleteAccountError({ email: CONTACT_EMAIL_ADDRESS }),
      )
    }
  }

  const userWroteDelete =
    text.toLowerCase().trim() === LL.support.delete().toLocaleLowerCase().trim()

  const AccountDeletionModal = (
    <Modal
      isVisible={modalVisible}
      onBackdropPress={closeModal}
      backdropOpacity={0.8}
      backdropColor={sg.sheet.scrim}
      avoidKeyboard={true}
    >
      <Surface look={sg.list.surface} style={styles.view} contentStyle={styles.content}>
        <View style={styles.actionButtons}>
          <Text style={styles.title}>{LL.support.deleteAccount()}</Text>
          <GaloyIconButton name="close" onPress={closeModal} size={"medium"} />
        </View>
        <Text style={styles.instruction}>
          {LL.support.typeDelete({ delete: LL.support.delete() })}
        </Text>
        <TextInput
          autoCapitalize="none"
          style={styles.textInput}
          onChangeText={setText}
          value={text}
          placeholder={LL.support.delete()}
          placeholderTextColor={sg.color.textMuted}
        />
        <View style={styles.actionButtons}>
          <GaloyPrimaryButton
            title="Confirm"
            disabled={!userWroteDelete}
            onPress={() => {
              closeModal()
              Alert.alert(
                LL.support.finalConfirmationAccountDeletionTitle(),
                LL.support.finalConfirmationAccountDeletionMessage(),
                [
                  { text: LL.common.cancel(), onPress: () => {} },
                  { text: LL.common.ok(), onPress: () => deleteUserAccount() },
                ],
              )
            }}
          />
          <GaloySecondaryButton title="Cancel" onPress={closeModal} />
        </View>
      </Surface>
    </Modal>
  )

  return (
    <>
      <Surface look={sg.list.surface}>
        <SettingsButton
          loading={loading}
          title={LL.support.deleteAccount()}
          variant="danger"
          onPress={deleteAccountAction}
        />
      </Surface>
      {AccountDeletionModal}
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    view: {
      marginHorizontal: sg.space.page,
    },
    content: {
      padding: sg.space.page,
      gap: sg.space.xl,
    },
    title: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
      fontSize: sg.type.button.size,
    },
    instruction: {
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
    },
    textInput: {
      minHeight: sg.size.rowHeight,
      borderRadius: sg.size.rowHeight / 2,
      borderWidth: sg.nameCard.field.border,
      borderColor: sg.nameCard.field.idleBorder,
      backgroundColor: sg.nameCard.field.fill,
      boxShadow: sg.nameCard.field.shadow,
      paddingHorizontal: sg.space.xl,
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.button.size,
    },
    actionButtons: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
  }
})
