import React, { useRef, useState } from "react"
import { Alert, StyleSheet, View } from "react-native"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { AdvancedModeModal } from "@app/components/advanced-mode-modal"
import { PillButton, RoundButton } from "@app/components/style-guide"
import { useFeatureFlags } from "@app/config/feature-flags-context"
import {
  AccountLevel,
  useHasPromptedSetDefaultAccountQuery,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useLevel } from "@app/graphql/level-context"
import { useBitcoinWalletMode } from "@app/hooks/use-bitcoin-wallet-mode"
import { useVisaCardEnabled } from "@app/hooks/use-visa-card-enabled"
import { useTapFlashcard, useTransferFlags } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { usePersistentStateContext } from "@app/store/persistent-state"

import { MoreIslands, MoreItem } from "./more-islands"

type Props = {
  /** Opens the account-create sheet, for a signed-out user. */
  setModalVisible: (val: boolean) => void
  /** Opens the default-account question before a first Receive in advanced mode. */
  setDefaultAccountModalVisible: (val: boolean) => void
}

/**
 * Send, Receive and More. More opens the islands: the eCash Card and the Visa
 * card (its switches), Swap (advanced mode), Top up and cash out (account level
 * and flag), Price, the Bitcoin switch (signed in, when available), and Ask
 * Flash (its flag).
 */
export const HomeActions: React.FC<Props> = ({
  setModalVisible,
  setDefaultAccountModalVisible,
}) => {
  const sg = useStyleGuide()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const isAuthed = useIsAuthed()
  const scanCard = useTapFlashcard()
  const mode = useBitcoinWalletMode()
  const { LL } = useI18nContext()
  const { currentLevel } = useLevel()
  const { persistentState } = usePersistentStateContext()
  const { data } = useHasPromptedSetDefaultAccountQuery()
  const { transferEnabled } = useTransferFlags()
  const { assistantEnabled, cardOrderEnabled } = useFeatureFlags()
  const visaCardEnabled = useVisaCardEnabled()
  const [moreVisible, setMoreVisible] = useState(false)
  // What a More item asked for, run once the sheet has hidden: iOS cannot open
  // the account-create sheet while this one is still closing.
  const pendingMore = useRef<(() => void) | undefined>(undefined)

  /** Signed out, every way to move money asks for an account first. */
  const go = (target: keyof RootStackParamList) => {
    if (!isAuthed) {
      setModalVisible(true)
      return
    }
    if (
      target === "receiveBitcoin" &&
      !data?.hasPromptedSetDefaultAccount &&
      persistentState.isAdvanceMode
    ) {
      setDefaultAccountModalVisible(true)
      return
    }
    navigation.navigate(target as never)
  }

  /** Closes the islands; the item acts once they have hidden. */
  const fromMore = (act: () => void) => () => {
    pendingMore.current = act
    setMoreVisible(false)
  }

  const runPendingMore = () => {
    const act = pendingMore.current
    pendingMore.current = undefined
    act?.()
  }

  const moreItems: MoreItem[] = [
    ...(isAuthed && mode.available
      ? [
          {
            key: "bitcoin-mode",
            group: "pill" as const,
            icon: "bitcoin" as const,
            label: LL.common.bitcoin(),
            checked: mode.enabled,
            onPress: fromMore(() => {
              mode
                .request(!mode.enabled)
                .catch(() =>
                  Alert.alert(
                    LL.common.warning(),
                    LL.GaloyAddressScreen.somethingWentWrong(),
                  ),
                )
            }),
          },
        ]
      : []),
    {
      key: "scan-card",
      group: "card",
      picture: "ecash",
      icon: "contactlessCard",
      label: LL.HomeScreen.scanCard(),
      onPress: fromMore(() => {
        scanCard().catch(() =>
          Alert.alert(LL.common.warning(), LL.GaloyAddressScreen.somethingWentWrong()),
        )
      }),
    },
    ...(persistentState.isAdvanceMode
      ? [
          {
            key: "swap",
            group: "tool" as const,
            icon: "swap" as const,
            label: LL.ConversionDetailsScreen.title(),
            onPress: fromMore(() => go("conversionDetails")),
          },
        ]
      : []),
    ...(currentLevel !== AccountLevel.Zero && transferEnabled
      ? [
          {
            key: "topup-cashout",
            group: "tool" as const,
            icon: "topUpCashOut" as const,
            label: LL.HomeScreen.topUpCashOut(),
            onPress: fromMore(() => go("TopupCashout")),
          },
        ]
      : []),
    {
      key: "price",
      group: "tool",
      icon: "price",
      label: LL.HomeScreen.price(),
      onPress: fromMore(() => navigation.navigate("priceHistory")),
    },
    ...(cardOrderEnabled
      ? [
          {
            key: "card-order",
            group: "tool" as const,
            icon: "contactlessCard" as const,
            label: LL.CardOrderScreen.getCard(),
            onPress: fromMore(() => go("CardOrder")),
          },
        ]
      : []),
    ...(assistantEnabled
      ? [
          {
            key: "ask-flash",
            group: "pill" as const,
            icon: "sparkle" as const,
            label: LL.HomeScreen.askFlash(),
            onPress: fromMore(() => go("askFlash")),
          },
        ]
      : []),
    ...(visaCardEnabled
      ? [
          {
            key: "visa-card",
            group: "card" as const,
            picture: "visa" as const,
            icon: "contactlessCard" as const,
            label: LL.VisaCard.title(),
            onPress: fromMore(() => go("VisaCard")),
          },
        ]
      : []),
  ]

  return (
    <View style={[styles.row, { gap: sg.space.md }]} testID="home-buttons">
      <PillButton
        variant="primary"
        label={LL.HomeScreen.send()}
        icon="send"
        glint
        onPress={() => go("sendBitcoinDestination")}
        testID="home-send"
      />
      <PillButton
        variant="secondary"
        label={LL.HomeScreen.receive()}
        icon="receive"
        onPress={() => go("receiveBitcoin")}
        testID="home-receive"
      />
      <RoundButton
        size="action"
        icon="more"
        accessibilityLabel={LL.HomeScreen.more()}
        onPress={() => setMoreVisible(true)}
        testID="home-more"
      />
      {mode.setupVisible && (
        <AdvancedModeModal
          isVisible={mode.setupVisible}
          setIsVisible={mode.setSetupVisible}
          hasRecoveryPhrase={mode.hasRecoveryPhrase}
        />
      )}
      <MoreIslands
        isVisible={moreVisible}
        onClose={() => setMoreVisible(false)}
        items={moreItems}
        onHidden={runPendingMore}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
})
