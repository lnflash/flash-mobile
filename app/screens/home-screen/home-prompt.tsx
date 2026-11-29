import React, { useEffect, useState } from "react"
import * as Keychain from "react-native-keychain"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { AdvancedModeModal } from "@app/components/advanced-mode-modal"
import { PromptPill, SgIconName } from "@app/components/style-guide"
import { useHomeAuthedQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAccountUpgrade, useReferralRewardFlag } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useAppSelector } from "@app/store/redux"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { KEYCHAIN_MNEMONIC_KEY } from "@app/utils/breez-sdk"
import { isUpgradePending, needsResubmit } from "@app/utils/identity-verification"

import {
  pickPrompt,
  PromptKind,
  promptDismissable,
  PromptState,
  UpgradeStatus,
} from "./home-prompts"

type PromptView = {
  icon: SgIconName
  label: string
  accessibilityLabel: string
  onPress: () => void
}

/**
 * The one prompt that applies, or nothing (home-prompts.ts decides which).
 * It replaces the old screen's carousel of seven cards and its "Login" and
 * "Set username" links.
 */
export const HomePrompt: React.FC = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const isAuthed = useIsAuthed()
  const { LL } = useI18nContext()
  const { persistentState, updateState } = usePersistentStateContext()
  const { status, reasonMessage } = useAppSelector((state) => state.accountUpgrade)
  const { data, loading } = useHomeAuthedQuery({ skip: !isAuthed })
  const { referralRewardEnabled } = useReferralRewardFlag()
  const [advanceModalVisible, setAdvanceModalVisible] = useState(false)
  const [hasRecoveryPhrase, setHasRecoveryPhrase] = useState(false)

  // Keeps the account-upgrade status current, as the carousel did.
  useAccountUpgrade()

  useEffect(() => {
    Keychain.getInternetCredentials(KEYCHAIN_MNEMONIC_KEY)
      .then((credentials) => {
        if (credentials) setHasRecoveryPhrase(true)
      })
      .catch(() => {})
  }, [])

  // SUBMITTED and UNDER_REVIEW both read as pending; MORE_INFO_NEEDED asks the
  // user to resubmit and carries the reviewer's message.
  const upgradeStatus: UpgradeStatus = needsResubmit(status)
    ? "moreInfo"
    : isUpgradePending(status)
    ? "pending"
    : "none"

  const state: PromptState = {
    isAuthed,
    accountLoaded: !loading && Boolean(data?.me),
    hasUsername: Boolean(data?.me?.username),
    hasEmail: Boolean(data?.me?.email?.address),
    level: data?.me?.defaultAccount.level,
    upgradeStatus,
    isAdvanceMode: Boolean(persistentState.isAdvanceMode),
    backedUpBtcWallet: Boolean(persistentState.backedUpBtcWallet),
    hasRecoveryPhrase,
    currencyChanged: Boolean(persistentState.currencyChanged),
    chatEnabled: Boolean(persistentState.chatEnabled),
    hasPostedToNostr: Boolean(persistentState.hasPostedToNostr),
    referralRewardEnabled: Boolean(referralRewardEnabled),
    closed: persistentState.closedQuickStartTypes ?? [],
  }

  const kind = pickPrompt(state)

  const dismiss = (closed: PromptKind) =>
    updateState((prev) => {
      if (!prev) return undefined
      return {
        ...prev,
        closedQuickStartTypes: [...(prev.closedQuickStartTypes ?? []), closed],
      }
    })

  const views: Record<PromptKind, () => PromptView> = {
    login: () => ({
      icon: "login",
      label: LL.HomeScreen.promptLogIn(),
      accessibilityLabel: LL.HomeScreen.promptLogIn(),
      onPress: () => navigation.navigate("getStarted"),
    }),
    backup: () => ({
      icon: "shield",
      label: LL.HomeScreen.promptBackUp(),
      accessibilityLabel: LL.HomeScreen.backupTitle(),
      onPress: () => navigation.navigate("BackupOptions"),
    }),
    upgrade: () => ({
      icon: "upgrade",
      label:
        upgradeStatus === "moreInfo"
          ? LL.HomeScreen.promptMoreInfo()
          : upgradeStatus === "pending"
          ? LL.HomeScreen.promptUpgradePending()
          : LL.HomeScreen.promptUpgrade(),
      accessibilityLabel:
        upgradeStatus === "moreInfo"
          ? `${LL.AccountUpgrade.statusMoreInfoNeeded()}: ${
              reasonMessage || LL.AccountUpgrade.statusMoreInfoNeededDesc()
            }`
          : upgradeStatus === "pending"
          ? LL.HomeScreen.upgradeTitlePending()
          : LL.HomeScreen.upgradeTitle(),
      onPress: () => navigation.navigate("AccountType"),
    }),
    username: () => ({
      icon: "at",
      label: LL.HomeScreen.promptUsername(),
      accessibilityLabel: LL.HomeScreen.promptUsername(),
      onPress: () => navigation.navigate("UsernameSet", { insideApp: true }),
    }),
    email: () => ({
      icon: "mail",
      label: LL.HomeScreen.promptEmail(),
      accessibilityLabel: LL.HomeScreen.emailTitle(),
      onPress: () => navigation.navigate("emailRegistrationInitiate"),
    }),
    currency: () => ({
      icon: "globe",
      label: LL.HomeScreen.promptCurrency(),
      accessibilityLabel: LL.HomeScreen.currencyTitle(),
      onPress: () => navigation.navigate("currency"),
    }),
    btcWallet: () => ({
      icon: "bitcoin",
      label: LL.HomeScreen.promptBitcoinWallet(),
      accessibilityLabel: LL.HomeScreen.btcWalletTitle(),
      onPress: () => setAdvanceModalVisible(true),
    }),
    socialPost: () => ({
      icon: "edit",
      label: LL.HomeScreen.promptPost(),
      accessibilityLabel: LL.NostrQuickStart.postHeading(),
      onPress: () => navigation.navigate("makeNostrPost"),
    }),
    invite: () => ({
      icon: "invite",
      label: LL.HomeScreen.promptInvite(),
      accessibilityLabel: LL.HomeScreen.inviteTitle(),
      onPress: () => navigation.navigate("InviteFriend"),
    }),
  }

  const view = kind && views[kind]()

  return (
    <>
      {kind && view && (
        <PromptPill
          icon={view.icon}
          label={view.label}
          accessibilityLabel={view.accessibilityLabel}
          onPress={view.onPress}
          onDismiss={promptDismissable(kind, state) ? () => dismiss(kind) : undefined}
          dismissLabel={LL.HomeScreen.hidePrompt()}
          testID={`home-prompt-${kind}`}
        />
      )}
      <AdvancedModeModal
        hasRecoveryPhrase={hasRecoveryPhrase}
        isVisible={advanceModalVisible}
        setIsVisible={setAdvanceModalVisible}
      />
    </>
  )
}
