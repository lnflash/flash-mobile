import React, { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, AppState, Linking, StyleSheet } from "react-native"
import { useFocusEffect } from "@react-navigation/native"
import { getMessaging } from "@react-native-firebase/messaging"

import { Screen } from "@app/components/screen"
import { VisaCardStateDocument } from "@app/graphql/generated"
import {
  useVisaCard,
  useVisaCardFreeze,
  useVisaCardIdentityLink,
  useVisaCardIssue,
  useVisaCardReveal,
  useVisaCardStart,
  useVisaCardTestAddMoney,
  useVisaCardTestPurchase,
} from "@app/hooks/use-visa-card"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { toastShow } from "@app/utils/toast"

import { VisaCardView } from "./visa-card-view"
import { toVisaCardView } from "./view-model"
import { WebSheet } from "./web-sheet"

type Sheet = {
  url: string
  mode: "reveal" | "identity"
}

const POLL_INTERVAL_MS = 2000
const POLL_WINDOW_MS = 60_000
const WEBHOOK_RETRY_MS = [1000, 3000, 6000]

type MutationError = { code?: string | null }

/**
 * Start, identity, issuance and the card itself. Every button talks to the
 * server; the state query is refetched after each change and polled only while
 * the server says it is still making the card or checking an identity.
 */
export const VisaCardScreen: React.FC = () => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { state, refetch, startPolling, stopPolling } = useVisaCard()
  const [start] = useVisaCardStart()
  const [issue] = useVisaCardIssue()
  const [freeze] = useVisaCardFreeze()
  const [identityLink] = useVisaCardIdentityLink()
  const [reveal] = useVisaCardReveal()
  const [testAddMoney] = useVisaCardTestAddMoney()
  const [testPurchase] = useVisaCardTestPurchase()

  const [busy, setBusy] = useState(false)
  const [sheet, setSheet] = useState<Sheet>()

  const view = state ? toVisaCardView(state) : undefined
  const waiting = view?.waiting ?? false

  const focusedRef = useRef(false)
  const waitingRef = useRef(waiting)
  const restartPollingRef = useRef(false)
  const skipFirstFocus = useRef(true)
  const deadlineRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const retryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const refetchRef = useRef(refetch)
  refetchRef.current = refetch

  const clearDeadline = useCallback(() => {
    if (deadlineRef.current !== undefined) {
      clearTimeout(deadlineRef.current)
      deadlineRef.current = undefined
    }
  }, [])

  const clearRetryTimers = useCallback(() => {
    retryTimersRef.current.forEach((timer) => clearTimeout(timer))
    retryTimersRef.current = []
  }, [])

  const openPollingWindow = useCallback(() => {
    startPolling(POLL_INTERVAL_MS)
    clearDeadline()
    deadlineRef.current = setTimeout(() => {
      deadlineRef.current = undefined
      stopPolling()
    }, POLL_WINDOW_MS)
  }, [clearDeadline, startPolling, stopPolling])

  useEffect(() => {
    const wasWaiting = waitingRef.current
    waitingRef.current = waiting

    if (waiting && !wasWaiting) {
      openPollingWindow()
    } else if (!waiting && wasWaiting) {
      stopPolling()
      clearDeadline()
    }
  }, [clearDeadline, openPollingWindow, stopPolling, waiting])

  // A mutation that lands after a deadline hands the screen a fresh window,
  // as long as the server still says it is working.
  useEffect(() => {
    if (!waiting) {
      restartPollingRef.current = false
      return
    }
    if (restartPollingRef.current) {
      restartPollingRef.current = false
      openPollingWindow()
    }
  }, [openPollingWindow, state, waiting])

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true
      if (skipFirstFocus.current) {
        skipFirstFocus.current = false
      } else {
        refetchRef.current().catch(() => undefined)
      }
      if (waitingRef.current) openPollingWindow()

      const unsubscribe = getMessaging().onMessage((message) => {
        if (message?.data?.type === "virtual_card") {
          refetchRef.current().catch(() => undefined)
        }
      })

      return () => {
        focusedRef.current = false
        unsubscribe()
        stopPolling()
        clearDeadline()
        clearRetryTimers()
      }
    }, [clearDeadline, clearRetryTimers, openPollingWindow, stopPolling]),
  )

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active" || !focusedRef.current) return
      refetchRef.current().catch(() => undefined)
      if (waitingRef.current) openPollingWindow()
    })
    return () => subscription.remove()
  }, [openPollingWindow])

  useEffect(() => () => clearDeadline(), [clearDeadline])

  const toastFor = (errors: ReadonlyArray<MutationError> | undefined | null) => {
    if (!errors || errors.length === 0) return
    switch (errors[0]?.code) {
      case "VIRTUAL_CARD_INVALID_INPUT":
        toastShow({ type: "error", message: LL.VisaCard.errorName() })
        break
      case "VIRTUAL_CARD_LIMIT":
        toastShow({ type: "error", message: LL.VisaCard.errorHasCard() })
        break
      case "VIRTUAL_CARD_TERMS_NEEDED":
        toastShow({ type: "error", message: LL.VisaCard.errorTerms() })
        break
      default:
        toastShow({ type: "error", message: LL.VisaCard.errorUnavailable() })
    }
  }

  const toastUnavailable = () =>
    toastShow({ type: "error", message: LL.VisaCard.errorUnavailable() })

  const scheduleWebhookRefetch = () => {
    clearRetryTimers()
    retryTimersRef.current = WEBHOOK_RETRY_MS.map((delay) =>
      setTimeout(() => {
        refetchRef.current().catch(() => undefined)
      }, delay),
    )
  }

  const runIssue = async () => {
    setBusy(true)
    restartPollingRef.current = true
    try {
      const result = await issue({
        refetchQueries: [VisaCardStateDocument],
        awaitRefetchQueries: true,
      })
      toastFor(result.data?.virtualCardIssue.errors)
    } catch {
      toastUnavailable()
    } finally {
      setBusy(false)
    }
  }

  const onStart = async (legalName: string, termsVersion?: string) => {
    setBusy(true)
    restartPollingRef.current = true
    try {
      const result = await start({
        variables: { legalName, termsVersion: termsVersion ?? "", acceptTerms: true },
        refetchQueries: [VisaCardStateDocument],
        awaitRefetchQueries: true,
      })
      const payload = result.data?.virtualCardStart
      toastFor(payload?.errors)
      if (!payload?.errors?.length && payload?.state?.step === "READY") {
        await runIssue()
      }
    } catch {
      toastUnavailable()
    } finally {
      setBusy(false)
    }
  }

  const onVerify = async () => {
    setBusy(true)
    try {
      const result = await identityLink()
      const payload = result.data?.virtualCardIdentityLink
      toastFor(payload?.errors)
      if (!payload?.errors?.length && payload?.url) {
        setSheet({ url: payload.url, mode: "identity" })
      } else if (!payload?.errors?.length) {
        toastUnavailable()
      }
    } catch {
      toastUnavailable()
    } finally {
      setBusy(false)
    }
  }

  const onReveal = async () => {
    setBusy(true)
    try {
      const result = await reveal()
      const payload = result.data?.virtualCardReveal
      toastFor(payload?.errors)
      if (!payload?.errors?.length && payload?.url) {
        setSheet({ url: payload.url, mode: "reveal" })
      } else if (!payload?.errors?.length) {
        toastUnavailable()
      }
    } catch {
      toastUnavailable()
    } finally {
      setBusy(false)
    }
  }

  const onFreeze = async (frozen: boolean) => {
    setBusy(true)
    restartPollingRef.current = true
    try {
      const result = await freeze({
        variables: { frozen },
        refetchQueries: [VisaCardStateDocument],
        awaitRefetchQueries: true,
      })
      const payload = result.data?.virtualCardFreeze
      toastFor(payload?.errors)
      if (!payload?.errors?.length) scheduleWebhookRefetch()
    } catch {
      toastUnavailable()
    } finally {
      setBusy(false)
    }
  }

  const onAddTestMoney = async () => {
    setBusy(true)
    restartPollingRef.current = true
    try {
      const result = await testAddMoney({
        variables: { amountCents: 5000 },
        refetchQueries: [VisaCardStateDocument],
        awaitRefetchQueries: true,
      })
      toastFor(result.data?.virtualCardTestAddMoney.errors)
    } catch {
      toastUnavailable()
    } finally {
      setBusy(false)
    }
  }

  const onTestPurchase = async () => {
    setBusy(true)
    restartPollingRef.current = true
    try {
      const result = await testPurchase({
        variables: { amountCents: 450, merchant: "COFFEE" },
        refetchQueries: [VisaCardStateDocument],
        awaitRefetchQueries: true,
      })
      const payload = result.data?.virtualCardTestPurchase
      toastFor(payload?.errors)
      if (!payload?.errors?.length) scheduleWebhookRefetch()
    } catch {
      toastUnavailable()
    } finally {
      setBusy(false)
    }
  }

  const closeSheet = useCallback(() => {
    const mode = sheet?.mode
    setSheet(undefined)
    if (mode === "identity") refetchRef.current().catch(() => undefined)
  }, [sheet?.mode])

  const onOpenTerms = (url: string) => {
    Linking.openURL(url).catch(() => undefined)
  }

  return (
    <Screen preset="fixed" style={styles.screen}>
      {view ? (
        <VisaCardView
          view={view}
          busy={busy}
          onStart={onStart}
          onOpenTerms={onOpenTerms}
          onVerify={onVerify}
          onIssue={runIssue}
          onReveal={onReveal}
          onFreeze={onFreeze}
          onAddTestMoney={onAddTestMoney}
          onTestPurchase={onTestPurchase}
          onSupport={() => undefined}
        />
      ) : (
        <ActivityIndicator color={sg.color.accent} style={styles.loading} />
      )}
      {sheet ? <WebSheet url={sheet.url} mode={sheet.mode} onClose={closeSheet} /> : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  screen: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  loading: {
    flex: 1,
  },
})
