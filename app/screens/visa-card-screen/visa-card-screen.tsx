import React, { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, AppState, Linking, StyleSheet } from "react-native"
import { LayoutAnimationConfig } from "react-native-reanimated"
import { useFocusEffect, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { getMessaging } from "@react-native-firebase/messaging"
import { getReadableVersion } from "react-native-device-info"

import ContactModal, {
  SupportChannels,
} from "@app/components/contact-modal/contact-modal"
import { Screen } from "@app/components/screen"
import { VisaCardStateDocument } from "@app/graphql/generated"
import {
  useVisaCard,
  useVisaCardFreeze,
  useVisaCardIdentityLink,
  useVisaCardIssue,
  useVisaCardLoad,
  useVisaCardReveal,
  useVisaCardStart,
  useVisaCardTestAddMoney,
  useVisaCardTestPurchase,
} from "@app/hooks/use-visa-card"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { isIos } from "@app/utils/helper"
import { toastShow } from "@app/utils/toast"

import { VisaCardErrorView, VisaCardView } from "./visa-card-view"
import { toVisaCardView } from "./view-model"
import { REVEAL_SECONDS } from "./card-reveal"
import { httpsOrigin, WebSheet } from "./web-sheet"

const POLL_INTERVAL_MS = 2000
const POLL_WINDOW_MS = 60_000
// A load still PENDING after the first window is checked this often...
const POLL_SLOW_MS = 15_000
// ...until this long after the window opened; then the screen keeps saying it
// is still going, and focus, the foreground or a push catch up.
const POLL_CAP_MS = 10 * 60_000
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
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { state, error, loading, refetch, startPolling, stopPolling } = useVisaCard()
  const {
    appConfig: {
      galoyInstance: { name: bankName },
    },
  } = useAppConfig()
  const [start] = useVisaCardStart()
  const [issue] = useVisaCardIssue()
  const [freeze] = useVisaCardFreeze()
  const [identityLink] = useVisaCardIdentityLink()
  const [reveal] = useVisaCardReveal()
  const [testAddMoney] = useVisaCardTestAddMoney()
  const [testPurchase] = useVisaCardTestPurchase()
  const { load, sending: loadSending, heldCents: loadHeldCents } = useVisaCardLoad()

  const [busy, setBusy] = useState(false)
  const [identityUrl, setIdentityUrl] = useState<string>()
  // The one-time link that draws the number on the card, kept only while it shows.
  const [revealUrl, setRevealUrl] = useState<string>()
  // The card glimmers from the press until the provider's page has drawn the number.
  const [revealPending, setRevealPending] = useState(false)
  const [supportVisible, setSupportVisible] = useState(false)
  // Closes the double-tap window before the re-render that `busy` needs.
  const inFlightRef = useRef(false)

  const view = state ? toVisaCardView(state) : undefined
  // The slot under the screen: the view, the error or the spinner. A swap
  // between them, or the view leaving the card for another step, mounts it
  // afresh with its exit fades skipped, so no faded view is still held while
  // the next one mounts in its place. Steps into the card keep the same view,
  // so its arrival still knows the card was just made.
  const slotRef = useRef({ screen: view?.screen, epoch: 0 })
  if (view && view.screen !== slotRef.current.screen) {
    if (slotRef.current.screen === "card") slotRef.current.epoch += 1
    slotRef.current.screen = view.screen
  }
  const waiting = view?.waiting ?? false
  // A load still moving keeps the polling going past the end of a window.
  const loadPendingRef = useRef(false)
  loadPendingRef.current = view?.lastLoad?.status === "PENDING"

  const focusedRef = useRef(false)
  // Moves on every hide and every time the user leaves the screen or the app,
  // so a reveal link asked for before that is dropped when it lands.
  const revealEpochRef = useRef(0)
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
    const stop = () => {
      deadlineRef.current = undefined
      stopPolling()
    }
    const endWindow = () => {
      // The window ends with the load still PENDING: slower checks, up to a cap.
      if (loadPendingRef.current) {
        startPolling(POLL_SLOW_MS)
        deadlineRef.current = setTimeout(stop, POLL_CAP_MS - POLL_WINDOW_MS)
        return
      }
      stop()
    }
    deadlineRef.current = setTimeout(endWindow, POLL_WINDOW_MS)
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
        revealEpochRef.current += 1
        setRevealUrl(undefined)
        unsubscribe()
        stopPolling()
        clearDeadline()
        clearRetryTimers()
      }
    }, [clearDeadline, clearRetryTimers, openPollingWindow, stopPolling]),
  )

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") {
        revealEpochRef.current += 1
        // Nothing runs in the background; the return to active catches up.
        stopPolling()
        clearDeadline()
        clearRetryTimers()
        return
      }
      if (!focusedRef.current) return
      refetchRef.current().catch(() => undefined)
      if (waitingRef.current) openPollingWindow()
    })
    return () => subscription.remove()
  }, [clearDeadline, clearRetryTimers, openPollingWindow, stopPolling])

  const hideNumber = useCallback(() => {
    revealEpochRef.current += 1
    setRevealUrl(undefined)
  }, [])

  // The number masks itself after a minute by a real timer, and at once when
  // the app leaves the foreground.
  useEffect(() => {
    if (!revealUrl) return undefined
    const timer = setTimeout(hideNumber, REVEAL_SECONDS * 1000)
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") hideNumber()
    })
    return () => {
      clearTimeout(timer)
      subscription.remove()
    }
  }, [revealUrl, hideNumber])

  useEffect(
    () => () => {
      clearDeadline()
      clearRetryTimers()
    },
    [clearDeadline, clearRetryTimers],
  )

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

  /**
   * One card request at a time: a second tap while one runs does nothing, so
   * two quick taps never send two mutations.
   */
  const exclusive =
    <A extends unknown[]>(run: (...args: A) => Promise<void>) =>
    (...args: A): Promise<void> => {
      if (inFlightRef.current) return Promise.resolve()
      inFlightRef.current = true
      setBusy(true)
      return run(...args).finally(() => {
        inFlightRef.current = false
        setBusy(false)
      })
    }

  /** A hosted link is kept only if it is https; anything else is refused. */
  const keepHttps = (url: string | null | undefined, keep: (url: string) => void) => {
    if (url && httpsOrigin(url)) {
      keep(url)
    } else {
      toastUnavailable()
    }
  }

  const issueCard = async () => {
    restartPollingRef.current = true
    try {
      const result = await issue({
        refetchQueries: [VisaCardStateDocument],
        awaitRefetchQueries: true,
      })
      toastFor(result.data?.virtualCardIssue.errors)
    } catch {
      toastUnavailable()
    }
  }

  const runIssue = exclusive(issueCard)

  const onStart = exclusive(async (legalName: string, termsVersion?: string) => {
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
        await issueCard()
      }
    } catch {
      toastUnavailable()
    }
  })

  const onVerify = exclusive(async () => {
    try {
      const result = await identityLink()
      const payload = result.data?.virtualCardIdentityLink
      toastFor(payload?.errors)
      if (!payload?.errors?.length) keepHttps(payload?.url, setIdentityUrl)
    } catch {
      toastUnavailable()
    }
  })

  const onReveal = exclusive(async () => {
    setRevealPending(true)
    const epoch = revealEpochRef.current
    try {
      const result = await reveal()
      // The number shows only if the user is still here, in the foreground,
      // and has not hidden it or left in the meantime; a late link is dropped.
      const stillWanted =
        focusedRef.current &&
        AppState.currentState === "active" &&
        revealEpochRef.current === epoch
      if (!stillWanted) return
      const payload = result.data?.virtualCardReveal
      toastFor(payload?.errors)
      if (!payload?.errors?.length) keepHttps(payload?.url, setRevealUrl)
    } catch {
      toastUnavailable()
    } finally {
      setRevealPending(false)
    }
  })

  const onFreeze = exclusive(async (frozen: boolean) => {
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
    }
  })

  const onAddTestMoney = exclusive(async () => {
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
    }
  })

  const onTestPurchase = exclusive(async () => {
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
    }
  })

  // The load call has its own one-at-a-time guard and its own key; a load that
  // lands after a polling deadline hands the screen a fresh window.
  const onLoad = (amountCents: number) => {
    restartPollingRef.current = true
    return load(amountCents)
  }

  const closeIdentity = useCallback(() => {
    setIdentityUrl(undefined)
    refetchRef.current().catch(() => undefined)
  }, [])

  const onRevealFail = useCallback(() => {
    revealEpochRef.current += 1
    setRevealUrl(undefined)
    toastShow({ type: "error", message: LL.VisaCard.errorUnavailable() })
  }, [LL])

  const onOpenTerms = (url: string) => {
    Linking.openURL(url).catch(() => undefined)
  }

  return (
    <Screen preset="fixed" style={styles.screen}>
      <LayoutAnimationConfig
        key={
          view ? `view-${slotRef.current.epoch}` : error && !loading ? "error" : "loading"
        }
        skipExiting
      >
        {view ? (
          <VisaCardView
            view={view}
            busy={busy}
            onStart={onStart}
            onOpenTerms={onOpenTerms}
            onVerify={onVerify}
            onIssue={runIssue}
            onReveal={onReveal}
            revealUrl={revealUrl}
            revealPending={revealPending}
            onHideNumber={hideNumber}
            onRevealFail={onRevealFail}
            onFreeze={onFreeze}
            onAddTestMoney={onAddTestMoney}
            onTestPurchase={onTestPurchase}
            onSupport={() => setSupportVisible(true)}
            onSeeAll={() => navigation.navigate("VisaCardHistory")}
            onLoad={onLoad}
            loadHeldCents={loadHeldCents}
            loadSending={loadSending}
          />
        ) : error && !loading ? (
          <VisaCardErrorView
            onRetry={() => {
              refetch().catch(() => undefined)
            }}
          />
        ) : (
          <ActivityIndicator color={sg.color.accent} style={styles.loading} />
        )}
      </LayoutAnimationConfig>
      {identityUrl ? <WebSheet url={identityUrl} onClose={closeIdentity} /> : null}
      {/* No legal name or card data goes into the message. */}
      <ContactModal
        isVisible={supportVisible}
        toggleModal={() => setSupportVisible((visible) => !visible)}
        messageBody={LL.support.defaultSupportMessage({
          os: isIos ? "iOS" : "Android",
          version: getReadableVersion(),
          bankName,
        })}
        messageSubject={LL.support.defaultEmailSubject({ bankName })}
        supportChannelsToHide={[SupportChannels.Mattermost]}
      />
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
