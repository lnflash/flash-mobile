import { layout } from "./layout"
import React, { useEffect, useState, useSyncExternalStore } from "react"
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  useColorScheme,
  View,
} from "react-native"
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context"
import RNBootSplash from "react-native-bootsplash"
import AsyncStorage from "@react-native-async-storage/async-storage"
import { ThemeProvider, createTheme } from "@rneui/themed"
import { FlashLogo } from "@app/components/style-guide/flash-logo"
import { demoAccess, DEMO_PHONE, demoPhone } from "./book"
import { DemoRepository } from "./repository"
import { DemoEntry, onDemoEntry } from "./session"
import { Action, Field, Txt, colors } from "./controls"
// Loading the sample screens on demand keeps the camera and catalogue off regular Home's startup path.
const DemoWallet = (
  props: React.ComponentProps<typeof import("./wallet").DemoWallet>,
) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires -- load sample screens only on demand
  const Wallet = (require("./wallet") as typeof import("./wallet")).DemoWallet
  return <Wallet {...props} />
}
const repo = new DemoRepository(AsyncStorage)
const themes = {
  dark: createTheme({ mode: "dark" }),
  light: createTheme({ mode: "light" }),
}
export function ReviewBoundary({ children }: { children: () => React.ReactNode }) {
  const os = useColorScheme()
  const book = useSyncExternalStore(repo.listen, repo.get)
  const [step, S] = useState<DemoEntry | null>(null),
    [ready, R] = useState(false),
    [error, E] = useState(""),
    [phone, P] = useState(""),
    [code, C] = useState(""),
    [working, W] = useState(false)
  const scheme =
    book?.theme && book.theme !== "system" ? book.theme : os === "dark" ? "dark" : "light"
  const c = colors(scheme === "dark")
  useEffect(() => {
    let live = true
    repo
      .load()
      .then(() => {
        if (live) R(true)
      })
      .catch(() => {
        if (live) E("Your demo could not be opened. Reset only the demo to continue.")
      })
    return () => {
      live = false
    }
  }, [])
  useEffect(
    () =>
      onDemoEntry((s) => {
        P(s === "code" ? DEMO_PHONE : "")
        C("")
        E("")
        S(s)
      }),
    [],
  )
  const hasLocalScreen = Boolean((ready && (book || step)) || error)
  // The regular navigator dismisses the native splash for live sessions. A restored
  // demo never mounts that navigator, so dismiss it once the local screen has mounted.
  useEffect(() => {
    if (hasLocalScreen) {
      RNBootSplash.hide({ fade: false }).catch(() => undefined)
    }
  }, [hasLocalScreen])
  async function leave() {
    await repo.leave()
    P("")
    C("")
    S(null)
    E("")
    R(true)
  }
  if (ready && !book && !step) return <>{children()}</>
  return (
    <SafeAreaProvider>
      <ThemeProvider theme={themes[scheme]}>
        <SafeAreaView style={[layout.fill, { backgroundColor: c.bg }]}>
          <StatusBar barStyle={scheme === "dark" ? "light-content" : "dark-content"} />
          {ready ? (
            book ? (
              <DemoWallet repo={repo} book={book} onExit={leave} />
            ) : (
              <KeyboardAvoidingView
                behavior={Platform.OS === "ios" ? "padding" : undefined}
                style={layout.fill}
              >
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={layout.entryForm}
                >
                  <FlashLogo width={112} />
                  <Txt kind="tag">FLASH DEMO</Txt>
                  <Txt kind="title">
                    {step === "phone" ? "Try a demo wallet" : "Enter the demo code"}
                  </Txt>
                  <Txt kind="sub">
                    {step === "phone"
                      ? "Explore a Level 3 account using simulated funds."
                      : "No SMS is sent. Use the six-digit demo code."}
                  </Txt>
                  {step === "phone" ? (
                    <>
                      <Field
                        key="phone"
                        testID="review-phone"
                        accessibilityLabel="Demo phone number"
                        keyboardType="phone-pad"
                        placeholder="+1 876-555-0110"
                        value={phone}
                        maxLength={24}
                        onChangeText={(v) => {
                          P(v)
                          E("")
                        }}
                      />
                      <Action
                        label="Continue"
                        id="review-phone-next"
                        onPress={() => {
                          if (!demoPhone(phone)) {
                            E("Use the demo number +1 876-555-0110.")
                            return
                          }
                          E("")
                          S("code")
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <Field
                        key="code"
                        testID="review-code"
                        accessibilityLabel="Demo code"
                        keyboardType="number-pad"
                        placeholder="Six-digit code"
                        maxLength={6}
                        value={code}
                        onChangeText={(v) => {
                          C(v)
                          E("")
                        }}
                      />
                      <Action
                        label="Open demo"
                        id="review-sign-in"
                        disabled={working || code.length !== 6}
                        onPress={() => {
                          if (!demoAccess(phone, code)) {
                            E("Incorrect demo code.")
                            return
                          }
                          W(true)
                          repo
                            .start()
                            .catch(() => E("Could not save the demo. Try again."))
                            .finally(() => W(false))
                        }}
                      />
                    </>
                  )}
                  {error ? <Txt kind="error">{error}</Txt> : null}
                  <Action
                    secondary
                    label="Back"
                    onPress={() => {
                      C("")
                      E("")
                      S(step === "code" ? "phone" : null)
                    }}
                  />
                </ScrollView>
              </KeyboardAvoidingView>
            )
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
