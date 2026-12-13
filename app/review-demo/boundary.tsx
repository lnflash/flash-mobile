import { layout } from "./layout"
import React, { useEffect, useState, useSyncExternalStore } from "react"
import { ActivityIndicator, StatusBar, useColorScheme, View } from "react-native"
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context"
import RNBootSplash from "react-native-bootsplash"
import { ThemeProvider, createTheme } from "@rneui/themed"
import { reviewWallet as repo } from "./session"
import { Action, Txt, colors } from "./controls"
// Loading the sample screens on demand keeps the camera and catalogue off regular Home's startup path.
const DemoWallet = (
  props: React.ComponentProps<typeof import("./wallet").DemoWallet>,
) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires -- load sample screens only on demand
  const Wallet = (require("./wallet") as typeof import("./wallet")).DemoWallet
  return <Wallet {...props} />
}
const themes = {
  dark: createTheme({ mode: "dark" }),
  light: createTheme({ mode: "light" }),
}
export function ReviewBoundary({ children }: { children: () => React.ReactNode }) {
  const os = useColorScheme()
  const book = useSyncExternalStore(repo.listen, repo.get)
  const [ready, R] = useState(false)
  const [error, E] = useState("")
  const scheme =
    book?.theme && book.theme !== "system" ? book.theme : os === "dark" ? "dark" : "light"
  const c = colors(scheme === "dark")
  useEffect(() => {
    let live = true
    repo
      .load()
      .then(() => {
        console.log("[e2e-boot] review boundary loaded") // ENG-935 DIAGNOSTIC
        if (live) R(true)
      })
      .catch(() => {
        if (live) E("Your demo could not be opened. Reset only the demo to continue.")
      })
    return () => {
      live = false
    }
  }, [])
  const hasLocalScreen = Boolean((ready && book) || error)
  // The regular navigator dismisses the native splash for live sessions. A restored
  // demo never mounts that navigator, so dismiss it once the local screen has mounted.
  useEffect(() => {
    if (hasLocalScreen) {
      RNBootSplash.hide({ fade: false }).catch(() => undefined)
    }
  }, [hasLocalScreen])
  async function leave() {
    await repo.leave()
    E("")
    R(true)
  }
  if (ready && !book && !error) return <>{children()}</>
  return (
    <SafeAreaProvider>
      <ThemeProvider theme={themes[scheme]}>
        <SafeAreaView style={[layout.fill, { backgroundColor: c.bg }]}>
          <StatusBar barStyle={scheme === "dark" ? "light-content" : "dark-content"} />
          {ready && book ? (
            <DemoWallet repo={repo} book={book} onExit={leave} />
          ) : error ? (
            <View style={layout.errorBox}>
              <Txt>{error}</Txt>
              <Action
                label="Reset demo"
                onPress={() => leave().catch(() => E("Storage unavailable. Try again."))}
              />
            </View>
          ) : (
            <ActivityIndicator accessibilityLabel="Opening Flash" color={c.brand} />
          )}
        </SafeAreaView>
      </ThemeProvider>
    </SafeAreaProvider>
  )
}
