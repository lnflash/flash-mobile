import * as Keychain from "react-native-keychain"

/**
 * The card order page on staging is behind HTTP basic auth. The login is
 * entered on the developer screen for test builds and kept in the Keychain
 * under a service of its own; the order WebView is handed it as
 * `basicAuthCredential`.
 */
const SERVER = "flash-card-order-staging"

export type StagingLogin = { username: string; password: string }

export const saveStagingLogin = async (
  username: string,
  password: string,
): Promise<void> => {
  await Keychain.setInternetCredentials(SERVER, username, password)
}

export const clearStagingLogin = async (): Promise<void> => {
  await Keychain.resetInternetCredentials({ server: SERVER })
}

export const readStagingLogin = async (): Promise<StagingLogin | undefined> => {
  try {
    const credentials = await Keychain.getInternetCredentials(SERVER)
    if (!credentials) return undefined
    return { username: credentials.username, password: credentials.password }
  } catch {
    return undefined
  }
}
