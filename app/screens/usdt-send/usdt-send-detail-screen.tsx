import React, { useCallback, useEffect, useRef, useState } from "react"
import { ActivityIndicator, AppState, StyleSheet, View } from "react-native"
import { Text } from "@rneui/themed"
import type { StackScreenProps } from "@react-navigation/stack"
import { useIsFocused } from "@react-navigation/native"
import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide/surface"
import { useHideBalanceQuery } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import type { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { useUsdtSend, type SendAccess } from "./usdt-send-access"
import { formatUsdt, isSettled, type Tracked } from "./usdt-send-engine"
import { DetailRow, SimulationBanner, failureText, statusKey } from "./usdt-send-parts"

type Props = StackScreenProps<RootStackParamList, "usdtSendDetail">

export default function UsdtSendDetailScreen({ navigation, route }: Props) {
  const access = useUsdtSend()
  const { data } = useHideBalanceQuery()
  return (
    <UsdtSendDetailView
      access={access}
      quoteId={route.params.quoteId}
      sendId={route.params.sendId}
      hideAmount={Boolean(data?.hideBalance)}
      onDone={() => navigation.goBack()}
    />
  )
}

/** Poll every 5 s for the first minute of watching, then every 30 s. */
const pollDelay = (since: number) => (Date.now() - since < 60_000 ? 5_000 : 30_000)

export function UsdtSendDetailView({
  access,
  quoteId,
  sendId,
  hideAmount,
  onDone,
}: {
  access: SendAccess
  quoteId?: string
  sendId?: string
  hideAmount: boolean
  onDone: () => void
}) {
  const { LL, locale } = useI18nContext()
  const sg = useStyleGuide()
  const focused = useIsFocused()
  const [tracked, setTracked] = useState<Tracked>()
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const sender = access.state === "ready" ? access.sender : undefined

  // Reopening and "Check again" both go through resume/open: they read the
  // server first and only ever re-submit with the key stored at approval.
  const load = useCallback(async () => {
    if (!sender || inFlight.current) return undefined
    inFlight.current = true
    setBusy(true)
    try {
      let next: Tracked | undefined
      if (quoteId) next = await sender.resume(quoteId)
      else if (sendId) next = await sender.open(sendId)
      setTracked(next)
      setFailed(false)
      return next
    } catch {
      setFailed(true)
      return undefined
    } finally {
      // eslint-disable-next-line require-atomic-updates -- ref used as a re-entrancy flag, only this function sets it
      inFlight.current = false
      setBusy(false)
    }
  }, [sender, quoteId, sendId])

  useEffect(() => {
    if (!focused || !sender) return undefined
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const since = Date.now()
    const tick = async () => {
      const next = await load()
      if (alive && !(next && isSettled(next))) timer = setTimeout(tick, pollDelay(since))
    }
    tick()
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") load()
    })
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
      sub.remove()
    }
  }, [focused, sender, load])

  const section = { padding: sg.space.lg, gap: sg.space.md }
  const muted = { color: sg.color.textMuted, fontFamily: sg.font.regular }

  if (access.state !== "ready" || (!tracked && !failed)) {
    return (
      <Screen
        backgroundColor={sg.color.page}
        style={{ ...layout.center, padding: sg.space.page, gap: sg.space.lg }}
      >
        {access.state === "unavailable" ? (
          <Text style={[layout.centerText, { color: sg.color.text }]}>
            {access.signedIn ? LL.UsdtSend.unavailable() : LL.UsdtSend.signIn()}
          </Text>
        ) : (
          <ActivityIndicator color={sg.color.accent} />
        )}
      </Screen>
    )
  }

  const quote = tracked?.approval?.quote
  const send = tracked?.kind === "send" ? tracked.send : undefined
  const simulated = send?.simulated ?? quote?.simulated ?? access.capability.simulated
  const key = tracked ? statusKey(tracked) : "checking"
  const amount = send?.amount ?? quote?.amount
  const fee = send?.fee ?? quote?.fee
  const total = send?.total ?? quote?.total
  const address = send?.address ?? quote?.address
  const money = (v?: string) => (v ? (hideAmount ? "••••" : formatUsdt(v)) : "")
  const when = (iso?: string) =>
    iso
      ? new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
      : ""
  const settled = tracked ? isSettled(tracked) : false

  return (
    <Screen
      preset="scroll"
      backgroundColor={sg.color.page}
      style={{ padding: sg.space.page, gap: sg.space.lg }}
    >
      {simulated && <SimulationBanner source={access.source} />}
      <Surface look={sg.list.surface} contentStyle={section}>
        <Text
          type="h2"
          accessibilityLiveRegion="polite"
          testID="usdt-send-status"
          style={{ color: sg.color.text }}
        >
          {LL.UsdtSend.status[key]()}
        </Text>
        <Text style={muted} testID="usdt-send-explain">
          {key === "failed" && send?.failureReason !== "PROVIDER_REJECTED"
            ? LL.UsdtSend.explain.failedLater()
            : LL.UsdtSend.explain[key]()}
        </Text>
        {send?.failureReason && (
          <DetailRow
            first
            label={LL.UsdtSend.reason()}
            value={failureText(LL, send.failureReason)}
            testID="usdt-send-reason"
          />
        )}
      </Surface>
      <Surface look={sg.list.surface} contentStyle={section}>
        <DetailRow
          first
          label={LL.UsdtSend.to()}
          value={address ?? ""}
          testID="usdt-send-to"
        />
        <DetailRow label={LL.UsdtSend.network()} value={LL.UsdtSend.networkValue()} />
        <DetailRow
          label={LL.UsdtSend.recipientGets()}
          value={money(amount)}
          testID="usdt-send-amount-value"
        />
        <DetailRow label={LL.UsdtSend.fee()} value={money(fee)} />
        <DetailRow strong label={LL.UsdtSend.total()} value={money(total)} />
        <DetailRow
          label={LL.UsdtSend.started()}
          value={when(tracked?.approval?.approvedAt ?? send?.createdAt)}
        />
        {send && <DetailRow label={LL.UsdtSend.updated()} value={when(send.updatedAt)} />}
        {tracked?.kind !== "refused" && (
          <DetailRow
            label={LL.UsdtSend.txHash()}
            testID="usdt-send-hash"
            value={
              send?.txHash ??
              (simulated ? LL.UsdtSend.txHashSimulated() : LL.UsdtSend.txHashPending())
            }
          />
        )}
        {send && <DetailRow label={LL.UsdtSend.reference()} value={send.id} />}
      </Surface>
      {failed && (
        <View accessibilityLiveRegion="polite">
          <Text style={[layout.centerText, muted]}>{LL.UsdtSend.refreshFailed()}</Text>
        </View>
      )}
      {!settled && (
        <PrimaryBtn
          type="outline"
          label={LL.UsdtSend.checkAgain()}
          testID="usdt-send-check-again"
          loading={busy}
          disabled={busy}
          onPress={() => {
            load()
          }}
        />
      )}
      <PrimaryBtn label={LL.UsdtSend.done()} onPress={onDone} />
    </Screen>
  )
}

const layout = StyleSheet.create({
  center: { flex: 1, justifyContent: "center" },
  centerText: { textAlign: "center" },
})
