import { useI18nContext } from "@app/i18n/i18n-react"
import { toastShow } from "@app/utils/toast"
import React, { useState } from "react"
import { NetworkErrorCode } from "./error-code"
import { Alert } from "react-native"
import { useIsAuthed } from "./is-authed-context"
import { useNetworkError } from "./network-error-context"
import { CommonActions, useNavigation } from "@react-navigation/native"

export const NetworkErrorComponent: React.FC = () => {
  const navigation = useNavigation()

  const { networkError, clearNetworkError } = useNetworkError()
  const { LL } = useI18nContext()
  const isAuthed = useIsAuthed()

  const [showedAlert, setShowedAlert] = useState(false)

  React.useEffect(() => {
    if (!networkError || !("statusCode" in networkError)) {
      return
    }

    if (networkError.statusCode >= 500) {
      // TODO translation
      toastShow({
        message: (translations) => translations.errors.network.server(),
        currentTranslation: LL,
      })

      return
    }

    if (networkError.statusCode >= 400 && networkError.statusCode < 500) {
      const errors =
        "result" in networkError &&
        typeof networkError.result === "object" &&
        networkError.result !== null &&
        "errors" in networkError.result &&
        Array.isArray(networkError.result.errors)
          ? networkError.result.errors
          : undefined
      let errorCode = errors?.[0]?.code

      if (!errorCode) {
        switch (networkError.statusCode) {
          case 401:
            errorCode = NetworkErrorCode.InvalidAuthentication
            break
        }
      }

      switch (errorCode) {
        case NetworkErrorCode.InvalidAuthentication:
          // Signed out already: this answers a request the last session left
          // behind, and there is no session to expire.
          if (!isAuthed) break

          // Only ask to sign in again. Signing out deletes the Bitcoin wallet's
          // recovery phrase, and a 401 can be a passing fault of the server.
          if (!showedAlert) {
            setShowedAlert(true)
            Alert.alert(LL.common.reauth(), "", [
              {
                text: LL.common.ok(),

                onPress: () => {
                  setShowedAlert(false)
                  navigation.dispatch(() => {
                    const routes = [{ name: "getStarted" }]
                    return CommonActions.reset({
                      routes,
                      index: routes.length - 1,
                    })
                  })
                },
              },
            ])
          }
          break

        default:
          // TODO translation
          toastShow({
            message: (translations) =>
              `StatusCode: ${
                networkError.statusCode
              }\nError code: ${errorCode}\n${translations.errors.network.request()}`,
            currentTranslation: LL,
          })
          break
      }

      clearNetworkError()
      return
    }

    if (networkError.message === "Network request failed") {
      // TODO translation
      toastShow({
        message: (translations) => translations.errors.network.connection(),
        currentTranslation: LL,
      })
    }
    clearNetworkError()
  }, [
    networkError,
    clearNetworkError,
    LL,
    isAuthed,
    showedAlert,
    setShowedAlert,
    navigation,
  ])

  return <></>
}
