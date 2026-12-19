import React, { useEffect, useRef, useState } from "react"
import { ActivityIndicator, BackHandler, View } from "react-native"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { CommonActions } from "@react-navigation/native"
import { StackScreenProps } from "@react-navigation/stack"
import { Text, makeStyles } from "@rneui/themed"

// components
import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide/surface"

// hooks
import { useDisplayCurrency, useSwap } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// utils
import { readSwapArrivalTimeoutMs } from "@app/config/swap-split-config"
import { toUsdMoneyAmount } from "@app/types/amounts"
import { waitForIncomingPayment } from "@app/utils/breez-sdk/wait-for-incoming-payment"
import { runSwapParts, SwapRunProgress, SwapRunResult } from "./run-swap-parts"

// types
import { RootStackParamList } from "@app/navigation/stack-param-lists"

type Props = StackScreenProps<RootStackParamList, "conversionProgress">

/**
 * Runs a Cash-to-Bitcoin swap and stays with it until the Bitcoin wallet has
 * the money, part by part when the swap was split.
 *
 * Before this screen the app left as soon as the server accepted the payment,
 * showing "not confirmed yet" for five seconds and going Home. IBEX's verdict
 * comes minutes later, so a swap IBEX could not route simply never arrived
 * and the user was told nothing. Here the outcome is the one the phone can
 * see for itself: the payment landing in the Bitcoin wallet, or not landing
 * within the wait. While it waits it also asks the server, which can say that
 * IBEX failed the payment (send-verdict.ts).
 */
export const ConversionProgressScreen: React.FC<Props> = ({ navigation, route }) => {
  const { parts, prepared } = route.params

  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { LL } = useI18nContext()
  const { formatMoneyAmount } = useDisplayCurrency()
  const {
    prepareUsdToBtcPart,
    payUsdToBtcPart,
    readUsdToBtcSendVerdict,
    usdBalanceCents,
  } = useSwap()

  const [progress, setProgress] = useState<SwapRunProgress>({
    partIndex: 0,
    partCount: parts.length,
    phase: "preparing",
    convertedCents: 0,
  })
  const [result, setResult] = useState<SwapRunResult>()

  // The run calls these across many renders: later parts must convert at the
  // price, and against the wallet, of their own moment, not of the first
  // render's.
  const prepareRef = useRef(prepareUsdToBtcPart)
  prepareRef.current = prepareUsdToBtcPart
  const payRef = useRef(payUsdToBtcPart)
  payRef.current = payUsdToBtcPart
  const verdictRef = useRef(readUsdToBtcSendVerdict)
  verdictRef.current = readUsdToBtcSendVerdict

  // A run pays money: it must start exactly once per visit, whatever re-runs
  // the effect (a strict-mode double invoke, a fast refresh).
  const started = useRef(false)
  const unmounted = useRef(false)

  useEffect(() => {
    unmounted.current = false
    if (!started.current) {
      started.current = true
      const timeoutMs = readSwapArrivalTimeoutMs()
      runSwapParts({
        parts,
        prepared,
        startingBalanceCents: usdBalanceCents,
        preparePart: (args) => prepareRef.current(args),
        payPart: (lnInvoice) => payRef.current(lnInvoice),
        waitForArrival: (lnInvoice, signal) =>
          waitForIncomingPayment({ paymentRequest: lnInvoice, timeoutMs, signal }),
        readSendVerdict: (lnInvoice) => verdictRef.current(lnInvoice),
        onProgress: (next) => {
          if (!unmounted.current) setProgress(next)
        },
        isCancelled: () => unmounted.current,
      })
        .then((res) => {
          if (unmounted.current) return
          if (res.stop) {
            // The on-screen copy alone would leave the failure rate by amount
            // invisible, and that rate is what sets the part size.
            getCrashlytics().recordError(
              new Error(
                `Swap run stopped: ${res.stop.kind}, part ${res.completedParts + 1} of ${
                  res.partCount
                }`,
              ),
            )
          }
          setResult(res)
        })
        .catch((err) => {
          // runSwapParts catches what its steps throw; this is the net under
          // it, so a bug there cannot leave the spinner up forever.
          getCrashlytics().recordError(
            err instanceof Error ? err : new Error(String(err)),
          )
          if (unmounted.current) return
          setResult({
            totalCents: parts.reduce((sum, cents) => sum + cents, 0),
            partCount: parts.length,
            completedParts: 0,
            convertedCents: 0,
            // Unknown how far it got, so nothing is claimed to be safely
            // back in the Cash wallet: the whole amount reads as unconfirmed.
            stoppedPartCents: parts.reduce((sum, cents) => sum + cents, 0),
            stop: { kind: "unconfirmed" },
          })
        })
    }
    return () => {
      unmounted.current = true
    }
    // The run is started once with the params this screen opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Every part arrived: the same success screen a one-payment swap ends on.
  const succeeded = result !== undefined && result.stop === null
  useEffect(() => {
    if (!succeeded) return
    navigation.dispatch((state) => {
      const routes = [
        { name: "Primary" },
        { name: "conversionSuccess", params: { pending: false } },
      ]
      return CommonActions.reset({ ...state, routes, index: routes.length - 1 })
    })
  }, [succeeded, navigation])

  // Leaving mid-run would not stop the part in flight, only hide it. The
  // Android back button does nothing until there is a result to leave.
  const running = result === undefined
  useEffect(() => {
    if (!running) return undefined
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true)
    return () => sub.remove()
  }, [running])

  const usd = (cents: number) =>
    formatMoneyAmount({ moneyAmount: toUsdMoneyAmount(cents) })

  if (!result || result.stop === null) {
    return (
      <Screen preset="fixed" backgroundColor={sg.color.page}>
        <View style={styles.container}>
          <ActivityIndicator size="large" color={sg.color.text} />
          <Text type="h2" style={styles.title}>
            {LL.ConversionProgressScreen.converting()}
          </Text>
          {progress.partCount > 1 && (
            <Text type="p1" style={styles.body}>
              {LL.ConversionProgressScreen.partOf({
                current: progress.partIndex + 1,
                total: progress.partCount,
              })}
            </Text>
          )}
          {progress.phase === "waiting" && (
            <Text type="p1" style={styles.muted}>
              {LL.ConversionProgressScreen.waiting()}
            </Text>
          )}
          {progress.convertedCents > 0 && (
            <Text type="p1" style={styles.body}>
              {LL.ConversionProgressScreen.convertedSoFar({
                amount: usd(progress.convertedCents),
              })}
            </Text>
          )}
          <Text type="p1" style={styles.muted}>
            {LL.ConversionProgressScreen.keepOpen()}
          </Text>
        </View>
      </Screen>
    )
  }

  const { stop, convertedCents, totalCents, stoppedPartCents } = result
  const partial = convertedCents > 0
  // What the run did not convert, less a part that may have been sent and
  // may yet arrive. The copy says "not converted", never "safe in your Cash
  // wallet": the phone sees what reached the Bitcoin wallet, not IBEX's books.
  const inFlightCents = stop.kind === "unconfirmed" ? stoppedPartCents ?? 0 : 0
  const remainingCents = totalCents - convertedCents - inFlightCents
  const refused =
    stop.kind === "failed" ||
    stop.kind === "fee-too-high" ||
    stop.kind === "not-delivered"

  let title = LL.ConversionProgressScreen.failedTitle()
  if (stop.kind === "unconfirmed") title = LL.ConversionProgressScreen.unconfirmedTitle()
  else if (partial) title = LL.ConversionProgressScreen.partialTitle()

  return (
    <Screen preset="scroll" backgroundColor={sg.color.page}>
      <View style={styles.container}>
        <GaloyIcon
          name={
            stop.kind === "unconfirmed" || partial ? "payment-pending" : "payment-error"
          }
          size={96}
        />
        <Text type="h2" style={styles.title}>
          {title}
        </Text>
        <Surface
          look={sg.list.surface}
          style={styles.receipt}
          contentStyle={styles.receiptContent}
        >
          {partial && (
            <Text type="p1" style={styles.body}>
              {LL.ConversionProgressScreen.convertedOf({
                converted: usd(convertedCents),
                total: usd(totalCents),
              })}
            </Text>
          )}
          {stop.kind === "unconfirmed" && inFlightCents > 0 && (
            <Text type="p1" style={styles.body}>
              {LL.ConversionProgressScreen.unconfirmed({ amount: usd(inFlightCents) })}
            </Text>
          )}
          {!partial && refused && (
            <Text type="p1" style={styles.body}>
              {LL.ConversionProgressScreen.nothingConverted()}
            </Text>
          )}
          {(partial || stop.kind === "unconfirmed") && remainingCents > 0 && (
            <Text type="p1" style={styles.body}>
              {LL.ConversionProgressScreen.notConverted({
                amount: usd(remainingCents),
              })}
            </Text>
          )}
          {stop.kind === "fee-too-high" && (
            <Text type="p1" style={styles.muted}>
              {LL.ConversionProgressScreen.feeTooHigh()}
            </Text>
          )}
          {stop.kind === "not-delivered" && (
            <Text type="p1" style={styles.muted}>
              {LL.ConversionProgressScreen.notDelivered()}
            </Text>
          )}
          {stop.kind === "failed" && stop.message && (
            <Text type="p1" style={styles.muted}>
              {LL.ConversionProgressScreen.reason({ message: stop.message })}
            </Text>
          )}
        </Surface>
      </View>
      <PrimaryBtn
        label={LL.common.backHome()}
        btnStyle={styles.button}
        onPress={() => navigation.popToTop()}
      />
    </Screen>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  container: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: sg.space.page,
    paddingVertical: sg.space.xl,
    gap: sg.space.lg,
  },
  title: {
    textAlign: "center",
    color: sg.color.text,
    fontFamily: sg.font.bold,
  },
  body: {
    textAlign: "center",
    color: sg.color.text,
    fontFamily: sg.font.regular,
  },
  muted: {
    textAlign: "center",
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
  },
  receipt: {
    alignSelf: "stretch",
  },
  receiptContent: {
    paddingHorizontal: sg.space.xl,
    paddingVertical: sg.space.lg,
    gap: sg.space.md,
    alignItems: "center",
  },
  button: {
    marginHorizontal: sg.space.page,
    marginBottom: sg.space.page,
  },
}))
