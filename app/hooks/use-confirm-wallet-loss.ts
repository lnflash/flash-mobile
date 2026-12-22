import { Alert } from "react-native"

import { useI18nContext } from "@app/i18n/i18n-react"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { hasUnsavedRecoveryPhrase } from "@app/utils/recovery-phrase"

/**
 * For buttons that sign out in one tap: goes ahead at once, unless that would
 * delete the only copy of the Bitcoin wallet's recovery phrase. Then it asks.
 */
export const useConfirmWalletLoss = () => {
  const { LL } = useI18nContext()
  const { persistentState } = usePersistentStateContext()

  return async (signOut: () => Promise<void>) => {
    if (!(await hasUnsavedRecoveryPhrase(persistentState.backedUpBtcWallet))) {
      await signOut()
      return
    }
    Alert.alert(
      LL.AccountScreen.logoutAlertTitle(),
      LL.AccountScreen.logoutBackupWarning(),
      [
        { text: LL.common.cancel(), style: "cancel" },
        { text: LL.AccountScreen.IUnderstand(), onPress: signOut },
      ],
    )
  }
}
