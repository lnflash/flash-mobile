import React, { useEffect, useRef, useState } from "react"
import { ActivityIndicator, StyleSheet, TextInput, View } from "react-native"
import { Text } from "@rneui/themed"
import type { StackScreenProps } from "@react-navigation/stack"
import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide/surface"
import { useI18nContext } from "@app/i18n/i18n-react"
import type { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { checksumAddress } from "@app/screens/usdt-receive/usdt-format"
import { useUsdtSend, type SendAccess, type SendSource } from "./usdt-send-access"
import {
  formatUsdt,
  SendRefused,
  type Capability,
  type Quote,
  type Sender,
  type Tracked,
} from "./usdt-send-engine"
import { DetailRow, SimulationBanner, sendErrorText } from "./usdt-send-parts"

type Props = StackScreenProps<RootStackParamList, "usdtSend">

export default function UsdtSendScreen({ navigation, route }: Props) {
  const [attempt, setAttempt] = useState(0)
  const access = useUsdtSend(attempt)
  return (
    <UsdtSendView
      access={access}
      address={route.params.address}
      onRetryAccess={() => setAttempt((n) => n + 1)}
      onApproved={(t) =>
        navigation.replace("usdtSendDetail", { quoteId: t.approval?.quoteId })
      }
    />
  )
}

export function UsdtSendView({
  access,
  address,
  onRetryAccess,
  onApproved,
}: {
  access: SendAccess
  address: string
  onRetryAccess: () => void
  onApproved: (t: Tracked) => void
}) {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  if (access.state !== "ready") {
    return (
      <Screen
        backgroundColor={sg.color.page}
        style={{ ...layout.center, padding: sg.space.page, gap: sg.space.lg }}
      >
        {access.state === "checking" ? (
          <>
            <ActivityIndicator color={sg.color.accent} />
            <Text style={[layout.centerText, { color: sg.color.textMuted }]}>
              {LL.UsdtSend.checkingAccess()}
            </Text>
          </>
        ) : (
          <>
            <Text style={[layout.centerText, { color: sg.color.text }]}>
              {access.signedIn ? LL.UsdtSend.unavailable() : LL.UsdtSend.signIn()}
            </Text>
            {access.signedIn && (
              <PrimaryBtn label={LL.UsdtSend.tryAgain()} onPress={onRetryAccess} />
            )}
          </>
        )}
      </Screen>
    )
  }
  return (
    <SendForm
      key={access.scope}
      sender={access.sender}
      capability={access.capability}
      source={access.source}
      address={address}
      onApproved={onApproved}
    />
  )
}

function SendForm({
  sender,
  capability,
  source,
  address,
  onApproved,
}: {
  sender: Sender
  capability: Capability
  source: SendSource
  address: string
  onApproved: (t: Tracked) => void
}) {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const [amount, setAmount] = useState("")
  const [quote, setQuote] = useState<Quote>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [now, setNow] = useState(Date.now())
  const locked = useRef(false)
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  useEffect(() => {
    if (!quote) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [quote])

  const shown = checksumAddress(address)
  const secondsLeft = quote
    ? Math.max(0, Math.ceil((Date.parse(quote.expiresAt) - now) / 1000))
    : 0
  const expired = Boolean(quote) && secondsLeft === 0

  async function guarded(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError("")
    try {
      await action()
    } finally {
      // eslint-disable-next-line require-atomic-updates -- ref used as a re-entrancy flag, only this function sets it
      locked.current = false
      if (alive.current) setBusy(false)
    }
  }

  const review = () =>
    guarded(async () => {
      try {
        const next = await sender.quote(address, amount)
        if (!alive.current) return
        setNow(Date.now())
        setQuote(next)
      } catch (err) {
        if (alive.current) setError(sendErrorText(LL, err))
      }
    })

  const approve = (q: Quote) =>
    guarded(async () => {
      try {
        const tracked = await sender.approve(q)
        if (!alive.current) return
        if (tracked.kind === "refused" && tracked.code === "QUOTE_EXPIRED") {
          // Nothing was sent; a fresh quote needs a fresh approval (new key).
          setQuote(undefined)
          setError(LL.UsdtSend.quoteExpired())
          return
        }
        onApproved(tracked)
      } catch (err) {
        if (!alive.current) return
        if (err instanceof SendRefused && err.code === "QUOTE_EXPIRED") setNow(Date.now())
        setError(sendErrorText(LL, err, true))
      }
    })

  const limits =
    capability.minAmount && capability.maxAmount
      ? LL.UsdtSend.limits({
          min: formatUsdt(capability.minAmount),
          max: formatUsdt(capability.maxAmount),
        })
      : undefined
  const section = { padding: sg.space.lg, gap: sg.space.md }
  const muted = { color: sg.color.textMuted, fontFamily: sg.font.regular }

  return (
    <Screen
      preset="scroll"
      keyboardShouldPersistTaps="handled"
      backgroundColor={sg.color.page}
      style={{ padding: sg.space.page, gap: sg.space.lg }}
    >
      {capability.simulated && <SimulationBanner source={source} />}
      <Surface look={sg.list.surface} contentStyle={section}>
        <DetailRow first label={LL.UsdtSend.to()} value={shown} testID="usdt-send-to" />
        <DetailRow
          label={LL.UsdtSend.network()}
          value={LL.UsdtSend.networkValue()}
          testID="usdt-send-network"
        />
        <DetailRow label={LL.UsdtSend.asset()} value="USDT" />
      </Surface>
      {quote ? (
        <Surface look={sg.list.surface} contentStyle={section}>
          <Text type="h2" style={{ color: sg.color.text }}>
            {LL.UsdtSend.reviewTitle()}
          </Text>
          <DetailRow
            first
            label={LL.UsdtSend.recipientGets()}
            value={formatUsdt(quote.amount)}
            testID="usdt-send-quote-amount"
          />
          <DetailRow
            label={LL.UsdtSend.fee()}
            value={formatUsdt(quote.fee)}
            testID="usdt-send-quote-fee"
          />
          <DetailRow
            strong
            label={LL.UsdtSend.total()}
            value={formatUsdt(quote.total)}
            testID="usdt-send-quote-total"
          />
          <Text style={muted}>{LL.UsdtSend.reviewNote()}</Text>
          <Text accessibilityLiveRegion="polite" style={muted} testID="usdt-send-expiry">
            {expired
              ? LL.UsdtSend.quoteExpired()
              : LL.UsdtSend.quoteValid({ seconds: secondsLeft })}
          </Text>
          {expired ? (
            <PrimaryBtn
              label={LL.UsdtSend.newQuote()}
              onPress={review}
              disabled={busy}
              loading={busy}
            />
          ) : (
            <PrimaryBtn
              label={LL.UsdtSend.approve()}
              onPress={() => approve(quote)}
              disabled={busy}
              loading={busy}
            />
          )}
          <PrimaryBtn
            type="clear"
            label={LL.UsdtSend.edit()}
            disabled={busy}
            onPress={() => {
              setQuote(undefined)
              setError("")
            }}
          />
        </Surface>
      ) : (
        <Surface look={sg.list.surface} contentStyle={section}>
          <Text type="h2" style={{ color: sg.color.text }}>
            {LL.UsdtSend.amount()}
          </Text>
          <TextInput
            value={amount}
            onChangeText={(v) => {
              setAmount(v)
              setError("")
            }}
            accessibilityLabel={LL.UsdtSend.amountHint()}
            testID="usdt-send-amount"
            keyboardType="decimal-pad"
            // The amount is the only thing to type: the keyboard is up on arrival.
            autoFocus
            placeholder="0.00"
            placeholderTextColor={sg.color.textMuted}
            maxLength={12}
            editable={!busy}
            style={{
              color: sg.color.text,
              fontFamily: sg.font.semibold,
              fontSize: sg.type.balanceFraction.size,
              minHeight: sg.size.rowHeight,
            }}
          />
          <Text style={muted}>{LL.UsdtSend.amountHint()}</Text>
          {limits && <Text style={muted}>{limits}</Text>}
          {capability.simulated && capability.simulatedBalance && (
            <Text style={muted} testID="usdt-send-sim-balance">
              {LL.UsdtSend.simulatedBalance({
                amount: formatUsdt(capability.simulatedBalance),
              })}
            </Text>
          )}
          <PrimaryBtn
            label={LL.UsdtSend.review()}
            onPress={review}
            disabled={!amount || busy}
            loading={busy}
          />
        </Surface>
      )}
      {error ? (
        <View accessibilityLiveRegion="polite">
          <Text
            style={[layout.centerText, { color: sg.color.text }]}
            testID="usdt-send-error"
          >
            {error}
          </Text>
        </View>
      ) : null}
    </Screen>
  )
}

const layout = StyleSheet.create({
  center: { flex: 1, justifyContent: "center" },
  centerText: { textAlign: "center" },
})
