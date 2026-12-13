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
import { useUserLogoutMutation } from "@app/graphql/generated"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { useAppDispatch } from "@app/store/redux"
import { useFlashcard } from "./useFlashcard"

// utils
import KeyStoreWrapper from "../utils/storage/secureStorage"
import { SCHEMA_VERSION_KEY } from "@app/config"
import { disconnectToSDK } from "@app/utils/breez-sdk"
import { removeIdentityDir } from "@app/utils/identity-files"

// store
import { resetAccountUpgrade } from "@app/store/redux/slices/accountUpgradeSlice"
import { resetFlashcardV2 } from "@app/store/redux/slices/flashcardV2Slice"
import { resetHomeActivity } from "@app/screens/home-screen/activity-memory"

const DEVICE_ACCOUNT_CREDENTIALS_KEY = "device-account"

const useLogout = () => {
  const client = useApolloClient()
  const dispatch = useAppDispatch()
  const { resetState } = usePersistentStateContext()
  const { resetFlashcard, forgetCashuCard } = useFlashcard()

  const [userLogoutMutation] = useUserLogoutMutation({
    fetchPolicy: "no-cache",
  })

  const logout = async (clearDeviceCred?: boolean) => {
    try {
      const deviceToken = await getMessaging().getToken()
      userLogoutMutation({ variables: { input: { deviceToken } } })
        .then(async (res) => {
          console.log("USER LOGOUT MUTATION RES: ", res.data?.userLogout)
          if (res.data?.userLogout.success) {
            await cleanUp(clearDeviceCred)
          }
        })
        .catch((err) => {
          console.log("USER LOGOUT MUTATION ERR: ", err)
        })
    } catch (err: unknown) {
      console.log("USER LOGOUT MUTATION ERR CATCH: ", err)
    }
  }

  const cleanUp = async (clearDeviceCred?: boolean) => {
    await Promise.all([
      stopAllUsdtLockScreens().catch(() => undefined),
      clearUsdtReceiptsOnLogout().catch(() => undefined),
      clearUsdtSendsOnLogout().catch(() => undefined),
    ])
    await disconnectToSDK()
    await client.cache.reset()
    await AsyncStorage.multiRemove([SCHEMA_VERSION_KEY])
    await KeyStoreWrapper.removeIsBiometricsEnabled()
    await KeyStoreWrapper.removePin()
    await KeyStoreWrapper.removePinAttempts()
    dispatch(resetUserSlice())
    // ENG-608: ID captures live under <documents>/idv/. Resetting the slice
    // below drops every reference to them, so wipe the directory first or the
    // photos of a government ID outlive the account that took them.
    await removeIdentityDir()
    dispatch(resetAccountUpgrade())
    resetState()
    // ENG-931: the next person starts with Home's recent activity closed.
    resetHomeActivity()
    resetFlashcard()
    // ENG-616: the Cashu cards this phone read belong to the account that read
    // them; the next account on the phone starts with none.
    forgetCashuCard()
    dispatch(resetFlashcardV2())

    if (clearDeviceCred) {
      await Keychain.resetInternetCredentials({ server: DEVICE_ACCOUNT_CREDENTIALS_KEY })
    }
  }

  return {
    logout,
    cleanUp,
  }
}

export default useLogout
