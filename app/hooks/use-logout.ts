import { clearUsdtReceiptsOnLogout } from "@app/screens/usdt-receive/connected"
import { stopAllUsdtLockScreens } from "@app/screens/usdt-receive/usdt-lock-screen"
import { clearUsdtSendsOnLogout } from "@app/screens/usdt-send/usdt-send-store"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { getMessaging } from "@react-native-firebase/messaging"
import * as Keychain from "react-native-keychain"

// store
import { resetUserSlice } from "@app/store/redux/slices/userSlice"

// hooks
import { useApolloClient } from "@apollo/client"
import {
  UserLogoutDocument,
  UserLogoutMutation,
  UserLogoutMutationVariables,
} from "@app/graphql/generated"
import {
  saveSignedOutState,
  usePersistentStateContext,
} from "@app/store/persistent-state"
import { useAppDispatch } from "@app/store/redux"
import { useFlashcard } from "./useFlashcard"

// utils
import KeyStoreWrapper from "../utils/storage/secureStorage"
import { SCHEMA_VERSION_KEY } from "@app/config"
import { disconnectToSDK } from "@app/utils/breez-sdk"
import { removeIdentityDir } from "@app/utils/identity-files"
import { settleWithin } from "@app/utils/settle-within"

// store
import { resetAccountUpgrade } from "@app/store/redux/slices/accountUpgradeSlice"
import { resetFlashcardV2 } from "@app/store/redux/slices/flashcardV2Slice"
import { resetHomeActivity } from "@app/screens/home-screen/activity-memory"

const DEVICE_ACCOUNT_CREDENTIALS_KEY = "device-account"

// A step that hangs must not hold up the ones after it.
const STEP_TIMEOUT_MS = 5000

const attempt = (step: () => unknown) => settleWithin(async () => step(), STEP_TIMEOUT_MS)

const clearBitcoinWallet = async () => {
  const clear = () =>
    attempt(async () => {
      await disconnectToSDK()
      return true
    })
  // Once more if it failed: the next account must not find this wallet.
  if (!(await clear())) await clear()
}

const useLogout = () => {
  const client = useApolloClient()
  const dispatch = useAppDispatch()
  const { resetState } = usePersistentStateContext()
  const { resetFlashcard, forgetCashuCard } = useFlashcard()

  /** Ask the server to end this session, if it can be reached. Never rejects. */
  const endServerSession = async (): Promise<void> => {
    try {
      // Without a push token the server can still end the session.
      const deviceToken = (await attempt(() => getMessaging().getToken())) as
        | string
        | undefined
      // On this client, not the hook's current one: it keeps the session's
      // token after the phone has forgotten it.
      await client.mutate<UserLogoutMutation, UserLogoutMutationVariables>({
        mutation: UserLogoutDocument,
        variables: { input: { deviceToken: deviceToken ?? "" } },
        fetchPolicy: "no-cache",
      })
    } catch {
      // The phone is signed out all the same.
    }
  }

  /**
   * Sign out, whatever the server says: for a person who asked to, and for too
   * many wrong PINs. Never for an expired session alone: this deletes the
   * Bitcoin wallet's recovery phrase. The phone is cleared when this resolves;
   * the server is told after that, in the background.
   */
  const logout = async (clearDeviceCred?: boolean) => {
    await cleanUp(clearDeviceCred)
    endServerSession()
  }

  // The order matters if the app is closed half way: the lock goes last, and
  // only once the session is off the disk, so what is left is still locked.
  const cleanUp = async (clearDeviceCred?: boolean) => {
    await Promise.all([
      attempt(stopAllUsdtLockScreens),
      attempt(clearUsdtReceiptsOnLogout),
      attempt(clearUsdtSendsOnLogout),
      clearBitcoinWallet(),
      // Without its watches: they would fetch the account's data again.
      attempt(() => client.cache.reset({ discardWatches: true })),
      attempt(() => AsyncStorage.multiRemove([SCHEMA_VERSION_KEY])),
      // ENG-608: ID captures live under <documents>/idv/. Resetting the slice
      // below drops every reference to them, so wipe the directory first or the
      // photos of a government ID outlive the account that took them.
      attempt(removeIdentityDir),
      clearDeviceCred &&
        attempt(() =>
          Keychain.resetInternetCredentials({ server: DEVICE_ACCOUNT_CREDENTIALS_KEY }),
        ),
    ])
    dispatch(resetUserSlice())
    dispatch(resetAccountUpgrade())
    // ENG-931: the next person starts with Home's recent activity closed.
    resetHomeActivity()
    resetFlashcard()
    // ENG-616: the Cashu cards this phone read belong to the account that read
    // them; the next account on the phone starts with none.
    forgetCashuCard()
    dispatch(resetFlashcardV2())

    resetState()
    if (!(await attempt(saveSignedOutState))) return
    await attempt(KeyStoreWrapper.removeIsBiometricsEnabled)
    await attempt(KeyStoreWrapper.removePin)
    await attempt(KeyStoreWrapper.removePinAttempts)
  }

  return {
    logout,
    cleanUp,
  }
}

export default useLogout
