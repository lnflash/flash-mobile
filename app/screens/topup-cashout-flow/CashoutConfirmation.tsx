import React, { useEffect, useRef, useState } from "react"
import { ActivityIndicator, ScrollView, View } from "react-native"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"

import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "@app/components/screen"
import CashoutFromWallet from "@app/components/topup-cashout-flow/CashoutFromWallet"
import CashoutQuote, {
  CashoutSummary,
} from "@app/components/topup-cashout-flow/CashoutQuote"
import CashoutWithdrawTo from "@app/components/topup-cashout-flow/CashoutWithdrawTo"
import { useCashoutAccounts } from "@app/components/topup-cashout-flow/use-cashout-accounts"
import { useActivityIndicator } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import {
  useBridgeCancelWithdrawalRequestMutation,
  useBridgeInitiateWithdrawalMutation,
  useBridgeWithdrawalRequestQuery,
  useCashoutScreenQuery,
  useInitiateCashoutMutation,
} from "@app/graphql/generated"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import { toUsdMoneyAmount } from "@app/types/amounts"

type Props = StackScreenProps<RootStackParamList, "CashoutConfirmation">
const usd = (cents: number) => `US$${(cents / 100).toFixed(2)}`
const dollarsToCents = (amount?: string | null) => {
  if (!amount || !/^\d+(\.\d{1,2}0*)?$/.test(amount)) return undefined
  const cents = Math.round(Number(amount) * 100)
  return Number.isSafeInteger(cents) ? cents : undefined
}

export default function CashoutConfirmation(props: Props) {
  const params = props.route.params
  return "offer" in params ? (
    <LocalConfirmation params={params} navigation={props.navigation} />
  ) : (
    <BridgeConfirmation params={params} navigation={props.navigation} />
  )
}

function useReviewAction() {
  const { LL } = useI18nContext()
  const { toggleActivityIndicator } = useActivityIndicator()
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState<string>()
  // Reserve the action synchronously. React state alone cannot stop two taps
  // before the next render, or confirmation and cancellation racing each other.
  const run = async (action: () => Promise<void>, unknownOnFailure = true) => {
    if (inFlight.current || uncertain) return
    inFlight.current = true
    setBusy(true)
    setError(undefined)
    toggleActivityIndicator(true)
    try {
      await action()
    } catch {
      setError(unknownOnFailure ? LL.Cashout.unknownResult() : LL.common.error())
      setUncertain(unknownOnFailure)
    } finally {
      // eslint-disable-next-line require-atomic-updates -- only the caller that acquired the lock reaches this finally
      inFlight.current = false
      setBusy(false)
      toggleActivityIndicator(false)
    }
  }
  return { run, error, setError, disabled: busy || uncertain }
}

function ReviewBalance() {
  const { data } = useCashoutScreenQuery({
    fetchPolicy: "cache-first",
    returnPartialData: true,
  })
  const wallet = getCashWallet(data?.me?.defaultAccount?.wallets)
  return wallet ? (
    <CashoutFromWallet usdBalance={toUsdMoneyAmount(wallet.balance)} />
  ) : null
}

function LocalConfirmation({
  navigation,
  params,
}: {
  navigation: Props["navigation"]
  params: Extract<Props["route"]["params"], { offer: unknown }>
}) {
  const { LL } = useI18nContext()
  const { colors } = useTheme().theme
  const s = useStyles()
  const action = useReviewAction()
  const [initiate] = useInitiateCashoutMutation()
  const { offer, bankAccountId } = params
  const { options } = useCashoutAccounts({
    source: "local",
    selectedAccountId: bankAccountId,
  })
  const chosen = options.find((account) => account.id === bankAccountId)
  const currentLabel =
    chosen?.bankName && chosen.last4 ? `${chosen.bankName} ••${chosen.last4}` : undefined
  const accountLabel = params.bankAccountLabel || currentLabel
  const showBankDetails = Boolean(chosen && currentLabel && currentLabel === accountLabel)
  // The cashout resolver historically returned milliseconds for this Timestamp;
  // the scalar also supports Unix seconds.
  const expiresMs = offer.expiresAt < 1e12 ? offer.expiresAt * 1000 : offer.expiresAt
  const [time, setTime] = useState(Date.now)
  const expired = !Number.isFinite(expiresMs) || time >= expiresMs
  useEffect(() => {
    if (expired) return
    const timer = setTimeout(
      () => setTime(Date.now()),
      Math.min(Math.max(expiresMs - Date.now(), 0), 2147483647),
    )
    return () => clearTimeout(timer)
  }, [expiresMs, expired, time])
  const receiveCents = offer.receiveJmd ?? offer.receiveUsd
  const summary: CashoutSummary | undefined =
    Number.isSafeInteger(offer.send) &&
    offer.send > 0 &&
    Number.isSafeInteger(offer.flashFee) &&
    offer.flashFee >= 0 &&
    offer.flashFee <= offer.send &&
    typeof receiveCents === "number" &&
    Number.isSafeInteger(receiveCents) &&
    receiveCents >= 0 &&
    accountLabel &&
    offer.walletId &&
    offer.offerId
      ? {
          total: usd(offer.send),
          fee: usd(offer.flashFee),
          payout:
            typeof offer.receiveJmd === "number"
              ? `J$${(receiveCents / 100).toFixed(2)}`
              : usd(receiveCents),
          accountLabel,
        }
      : undefined
  const confirm = () => {
    if (!summary || !Number.isFinite(expiresMs) || Date.now() >= expiresMs) {
      setTime(Date.now())
      return
    }
    return action.run(async () => {
      const result = await initiate({
        variables: { input: { walletId: offer.walletId, offerId: offer.offerId } },
      })
      const payload = result.data?.initiateCashout
      if (payload?.errors?.length) {
        action.setError(payload.errors[0].message)
        return
      }
      if (!payload?.id) throw new Error("Unconfirmed cashout")
      navigation.replace("CashoutSuccess", summary)
    })
  }
  return (
    <Screen>
      <ScrollView contentContainerStyle={s.content}>
        <ReviewBalance />
        {summary && (
          <CashoutQuote
            summary={showBankDetails ? { ...summary, accountLabel: undefined } : summary}
            exchangeRate={
              offer.exchangeRate
                ? `US$1 = J$${(offer.exchangeRate / 100).toFixed(2)}`
                : undefined
            }
          />
        )}
        {showBankDetails && <CashoutWithdrawTo selectedAccountId={bankAccountId} />}
        <Text style={s.note}>
          {expired
            ? LL.Cashout.offerExpired()
            : LL.Cashout.validUntil({
                time: new Date(expiresMs).toLocaleTimeString([], {
                  hour: "numeric",
                  minute: "2-digit",
                }),
              })}
        </Text>
        {(!summary || action.error) && (
          <Text accessibilityRole="alert" color={colors.error}>
            {action.error ?? LL.Cashout.quoteUnavailable()}
          </Text>
        )}
      </ScrollView>
      <View style={s.actions}>
        <PrimaryBtn
          label={LL.common.confirm()}
          disabled={action.disabled || expired || !summary}
          onPress={confirm}
        />
      </View>
    </Screen>
  )
}

function BridgeConfirmation({
  navigation,
  params,
}: {
  navigation: Props["navigation"]
  params: Extract<Props["route"]["params"], { bridgeWithdrawalId: string }>
}) {
  const { LL } = useI18nContext()
  const { colors } = useTheme().theme
  const s = useStyles()
  const action = useReviewAction()
  const { bridgeWithdrawalId: id } = params
  const { options: accounts } = useCashoutAccounts({ source: "bridge" })
  const [initiate] = useBridgeInitiateWithdrawalMutation()
  const [cancel] = useBridgeCancelWithdrawalRequestMutation()
  const { data, loading } = useBridgeWithdrawalRequestQuery({
    variables: { id },
    fetchPolicy: "network-only",
  })
  const withdrawal = data?.bridgeWithdrawalRequest
  const linked = accounts.find((account) => account.id === withdrawal?.externalAccountId)
  const accountLabel =
    params.bridgeAccountLabel ||
    (linked?.bankName && linked.last4
      ? `${linked.bankName} ••${linked.last4}`
      : undefined)
  const total = dollarsToCents(withdrawal?.amount)
  const fee = dollarsToCents(withdrawal?.estimatedCustomerFee)
  const payout = dollarsToCents(withdrawal?.finalAmount)
  const summary: CashoutSummary | undefined =
    withdrawal?.id === id &&
    withdrawal.status === "pending" &&
    ["usd", "usdt"].includes(withdrawal.currency?.toLowerCase()) &&
    total !== undefined &&
    total > 0 &&
    accountLabel
      ? {
          total: usd(total),
          fee: fee === undefined ? undefined : usd(fee),
          payout: payout === undefined ? undefined : usd(payout),
          estimated: true,
          accountLabel,
        }
      : undefined
  const confirm = () => {
    if (loading || !summary) return
    return action.run(async () => {
      const result = await initiate({ variables: { input: { withdrawalId: id } } })
      const payload = result?.data?.bridgeInitiateWithdrawal
      if (payload?.errors?.length) {
        action.setError(payload.errors[0].message)
        return
      }
      const accepted = payload?.withdrawal
      if (accepted?.failureReason) {
        action.setError(accepted.failureReason)
        return
      }
      if (
        accepted?.id !== id ||
        !["usdt_sent", "submitted", "completed"].includes(accepted.status)
      )
        throw new Error("Unconfirmed withdrawal")
      navigation.replace("CashoutSuccess", summary)
    })
  }
  const onCancel = () =>
    action.run(async () => {
      const result = await cancel({ variables: { input: { withdrawalId: id } } })
      const payload = result.data?.bridgeCancelWithdrawalRequest
      if (payload?.errors?.length) {
        action.setError(payload.errors[0].message)
        return
      }
      if (!payload?.withdrawal) throw new Error("Unconfirmed cancellation")
      navigation.goBack()
    }, false)
  return (
    <Screen>
      <ScrollView contentContainerStyle={s.content}>
        <ReviewBalance />
        {loading ? (
          <ActivityIndicator color={colors.grey2} />
        ) : (
          summary && <CashoutQuote summary={summary} />
        )}
        {(action.error || (!loading && !summary)) && (
          <Text accessibilityRole="alert" color={colors.error}>
            {action.error ?? LL.Cashout.quoteUnavailable()}
          </Text>
        )}
      </ScrollView>
      <View style={s.actions}>
        <PrimaryBtn
          label={LL.common.confirm()}
          disabled={loading || !summary || action.disabled}
          onPress={confirm}
        />
        <PrimaryBtn
          type="outline"
          label={LL.common.cancel()}
          disabled={action.disabled}
          onPress={onCancel}
        />
      </View>
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    content: { padding: g.space.page, gap: g.space.xl },
    actions: {
      paddingHorizontal: g.space.page,
      paddingVertical: g.space.sm,
      gap: g.space.sm,
    },
    note: {
      color: g.color.textMuted,
      fontFamily: g.font.regular,
      fontSize: g.type.caption.size,
    },
  }
})
