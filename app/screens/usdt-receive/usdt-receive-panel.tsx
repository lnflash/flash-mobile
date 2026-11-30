import React, { useEffect, useRef, useState } from "react"
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  Share,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native"
import { Text } from "@rneui/themed"
import Clipboard from "@react-native-clipboard/clipboard"
import QRCode from "react-native-qrcode-svg"
import { useIsFocused } from "@react-navigation/native"
import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { parseAmount, type Entry, type Receiver, type Receipt } from "./usdt-engine"
import { usdtAmount, usdtPaymentURI } from "./usdt-format"

type Props = {
  receiver: Receiver
  hideAmount: boolean
  onFollow: (receipt: Receipt, hidden: boolean, ask: boolean) => Promise<void>
  onStop: (receipt: Receipt) => Promise<void>
  readOnly?: boolean
}

export function UsdtReceivePanel({
  receiver,
  hideAmount,
  onFollow,
  onStop,
  readOnly = false,
}: Props) {
  const sg = useStyleGuide()
  const { width } = useWindowDimensions()
  const isFocused = useIsFocused()
  const [entry, setEntry] = useState<Entry | null>(null)
  const [amount, setAmount] = useState("")
  const [editing, setEditing] = useState(false)
  const [initializing, setInitializing] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [copied, setCopied] = useState(false)
  const active = useRef(true)
  const lastNative = useRef("")
  const locked = useRef(false)
  const retryPoll = useRef<() => void>(() => {})
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  useEffect(() => {
    if (!isFocused) return
    let alive = true
    let polling = false
    async function refresh() {
      if (polling || AppState.currentState !== "active") return
      polling = true
      try {
        const saved = await receiver.restore()
        if (!alive) return
        setEntry(saved)
        const next =
          saved?.receipt && saved.receipt.status !== "PAID"
            ? await receiver.refresh()
            : saved
        if (alive) {
          setEntry(next)
          setError("")
        }
      } catch {
        if (alive) setError("Couldn’t refresh this request.")
      } finally {
        if (alive) setInitializing(false)
        polling = false
      }
    }
    retryPoll.current = () => {
      void refresh()
    }
    void refresh()
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh()
    })
    const timer = setInterval(refresh, 8000)
    return () => {
      alive = false
      clearInterval(timer)
      sub.remove()
    }
  }, [receiver, isFocused])

  const receipt = entry?.receipt
  const state = receipt?.status
  useEffect(() => {
    if (!entry?.following || !receipt || !isFocused) return
    const revision = [receipt.id, receipt.status, hideAmount].join("/")
    if (lastNative.current === revision) return
    lastNative.current = revision
    void onFollow(receipt, hideAmount, false).catch(() => {
      if (lastNative.current === revision) lastNative.current = ""
    })
  }, [entry?.following, receipt, hideAmount, isFocused, onFollow])

  async function perform(action: () => Promise<void>) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError("")
    try {
      await action()
    } catch {
      if (active.current) setError("Couldn’t finish. Try again.")
    } finally {
      locked.current = false
      if (active.current) setBusy(false)
    }
  }
  const request = (value: number) =>
    perform(async () => {
      Keyboard.dismiss()
      const next =
        entry && editing
          ? await receiver.newRequest(entry.requestId, value)
          : await receiver.create(value)
      if (active.current) {
        setEntry(next)
        setEditing(false)
        setCopied(false)
      }
      if (editing && entry?.following && entry.receipt) await onStop(entry.receipt)
    })
  const follow = () =>
    perform(async () => {
      if (!entry || !receipt) return
      await onFollow(receipt, hideAmount, true)
      const followed = await receiver.follow(entry.requestId)
      lastNative.current = [receipt.id, receipt.status, hideAmount].join("/")
      if (active.current) setEntry(followed)
    })
  const section = { gap: sg.space.lg, padding: sg.space.lg }
  const muted = { color: sg.color.textMuted, fontFamily: sg.font.medium }
  const entering = !entry || editing
  const minor = parseAmount(amount)
  const showQR = state === "AWAITING_PAYMENT" && receipt && !readOnly
  const statusText =
    state === "PAID"
      ? "Paid"
      : state === "DETECTED"
      ? "Payment detected"
      : receipt
      ? "Awaiting payment"
      : "Preparing request"

  return (
    <Screen
      preset="scroll"
      keyboardShouldPersistTaps="handled"
      backgroundColor={sg.color.page}
      style={{ padding: sg.space.page, gap: sg.space.lg }}
    >
      <Surface look={sg.list.surface} contentStyle={section}>
        <Text style={{ color: sg.color.accent, fontFamily: sg.font.semibold }}>
          USDT · Ethereum (ERC-20)
        </Text>
        {initializing ? (
          <ActivityIndicator color={sg.color.accent} />
        ) : entering ? (
          <>
            <Text type="h2" style={{ color: sg.color.text }}>
              Request amount
            </Text>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              accessibilityLabel="USDT amount"
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={sg.color.textMuted}
              maxLength={14}
              style={{
                color: sg.color.text,
                fontFamily: sg.font.semibold,
                fontSize: sg.type.balanceFraction.size,
                minHeight: sg.size.rowHeight,
              }}
            />
            <PrimaryBtn
              label="Show QR"
              onPress={() => minor && void request(minor)}
              disabled={!minor || busy}
              loading={busy}
            />
            {editing && (
              <PrimaryBtn
                label="Back to receipt"
                type="clear"
                onPress={() => setEditing(false)}
              />
            )}
          </>
        ) : (
          <>
            <Text
              type="h2"
              accessibilityLiveRegion="polite"
              testID="usdt-receipt-status"
              style={{ color: sg.color.text }}
            >
              {statusText}
            </Text>
            <Text type="h1" style={{ color: sg.color.text }}>
              {hideAmount ? "••••" : usdtAmount(entry.amountMinor)}
            </Text>
            {showQR && (
              <View
                style={{
                  alignSelf: "center",
                  backgroundColor: "white",
                  padding: sg.space.xl,
                  borderRadius: sg.space.lg,
                }}
                accessible
                accessibilityLabel="Ethereum USDT payment QR"
              >
                <QRCode
                  value={usdtPaymentURI(receipt.address, receipt.amountMinor)}
                  size={Math.max(
                    1,
                    Math.min(
                      sg.size.heroHeight,
                      width - 2 * (sg.space.page + sg.space.lg + sg.space.xl),
                    ),
                  )}
                />
              </View>
            )}
            {showQR && (
              <>
                <Text selectable style={muted}>
                  {receipt.address}
                </Text>
                <View style={{ flexDirection: "row", gap: sg.space.sm }}>
                  <PrimaryBtn
                    type="outline"
                    label={copied ? "Copied" : "Copy address"}
                    btnStyle={{ flex: 1 }}
                    onPress={() => {
                      Clipboard.setString(receipt.address)
                      setCopied(true)
                    }}
                  />
                  <PrimaryBtn
                    type="outline"
                    label="Share address"
                    btnStyle={{ flex: 1 }}
                    onPress={() =>
                      void perform(async () => {
                        await Share.share({ message: receipt.address })
                      })
                    }
                  />
                </View>
              </>
            )}
            {state === "DETECTED" && (
              <Text style={muted}>Waiting for wallet credit.</Text>
            )}
            {state === "PAID" && (
              <Text style={muted}>Credited to your Flash wallet.</Text>
            )}
            {receipt && state !== "PAID" && (
              <PrimaryBtn
                label={
                  entry.following ? "Following on lock screen" : "Follow on lock screen"
                }
                disabled={busy || Boolean(entry.following)}
                onPress={follow}
              />
            )}
            {!receipt && (
              <PrimaryBtn
                label="Try again"
                onPress={() => void request(entry.amountMinor)}
                disabled={busy}
              />
            )}
            {!readOnly && state !== "DETECTED" && receipt && (
              <PrimaryBtn
                label="New request"
                type="clear"
                disabled={busy}
                onPress={() => {
                  setEditing(true)
                  setAmount("")
                  setError("")
                }}
              />
            )}
          </>
        )}
        {error && (
          <>
            <Text accessibilityLiveRegion="polite" style={muted}>
              {error}
            </Text>
            <PrimaryBtn
              label="Refresh"
              type="clear"
              onPress={() => retryPoll.current()}
            />
          </>
        )}
      </Surface>
    </Screen>
  )
}
