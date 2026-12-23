import { useIsFocused } from "@react-navigation/native"
import { MutableRefObject, useCallback, useEffect, useRef, useState } from "react"
import { AppState } from "react-native"
import NfcManager from "react-native-nfc-manager"

import { getCardBridge } from "@app/utils/cashu-card-bridge"
import { nfcState } from "@app/utils/cashu-card-nfc"

/**
 * When the top-up's card holds start. A hold starts only while the screen is
 * focused, the app is active and the screen has not been left (`leftRef`):
 *
 * - `autoKey`: the hold that starts by itself (the load hold once the money
 *   is minted), at most once for each key. A cancel or a failure never starts
 *   it again; the screen offers "Try again" (`press`).
 * - `press(run)`: a hold a press asked for (the check hold, a resumed load,
 *   "Try again").
 *
 * With no card bridge set and NFC off (Android), nothing starts: `nfcOff` is
 * set for the screen's "Turn on NFC", and the waiting hold starts by itself
 * when the app comes back active with NFC on.
 */
export const useTopUpHolds = ({
  autoKey,
  onAuto,
  leftRef,
}: {
  autoKey?: string
  onAuto: () => void
  leftRef: MutableRefObject<boolean>
}) => {
  const isFocused = useIsFocused()
  const [active, setActive] = useState(AppState.currentState === "active")
  const [nfcOff, setNfcOff] = useState(false)
  // The one hold waiting to start, a press's or the automatic one's.
  const pending = useRef<(() => void) | undefined>(undefined)
  // Bumped whenever `pending` is set, so the start effect looks again.
  const [asked, setAsked] = useState(0)
  const armedFor = useRef<string | undefined>(undefined)
  const onAutoRef = useRef(onAuto)
  onAutoRef.current = onAuto

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setActive(state === "active"),
    )
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    if (!autoKey || armedFor.current === autoKey) return
    armedFor.current = autoKey
    pending.current = () => onAutoRef.current()
    setAsked((n) => n + 1)
  }, [autoKey])

  useEffect(() => {
    if (!pending.current || !isFocused || !active || leftRef.current) return undefined
    let live = true
    const state = getCardBridge() ? Promise.resolve("ready" as const) : nfcState()
    state.then((now) => {
      if (!live || leftRef.current || !pending.current) return
      if (now === "off") {
        setNfcOff(true)
        return
      }
      setNfcOff(false)
      const run = pending.current
      pending.current = undefined
      run()
    })
    return () => {
      live = false
    }
  }, [asked, isFocused, active, leftRef])

  const press = useCallback((run: () => void) => {
    pending.current = run
    setAsked((n) => n + 1)
  }, [])

  const openNfcSettings = useCallback(() => {
    NfcManager.goToNfcSetting().catch(() => undefined)
  }, [])

  return { nfcOff, press, openNfcSettings }
}
