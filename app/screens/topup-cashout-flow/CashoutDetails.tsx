import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useRef, useState } from "react"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { ScrollView } from "react-native-gesture-handler"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// components
import { Screen } from "@app/components/screen"
import { AmountInput } from "@app/components/amount-input"
import {
  CashoutAccountPicker,
  CashoutFromWallet,
  CashoutPercentage,
  CashoutWithdrawTo,
} from "@app/components/topup-cashout-flow"

// hooks
import {
  useBankAccountsQuery,
  useBridgeExternalAccountsQuery,
  useBridgeRequestWithdrawalMutation,
  useCashoutRateQuery,
  useCashoutScreenQuery,
  useRequestCashoutMutation,
  WalletCurrency,
} from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useActivityIndicator, useDisplayCurrency, usePriceConversion } from "@app/hooks"

// utils
import {
  MoneyAmount,
  percentageOfBalance,
  toUsdMoneyAmount,
  toWalletAmount,
  WalletOrDisplayCurrency,
} from "@app/types/amounts"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { View } from "react-native"
import { PrimaryBtn } from "@app/components/buttons"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import {
  estimateJmdReceiveCents,
  pickDefaultBankAccount,
  pickDefaultExternalAccount,
  selectsJmdPayout,
} from "./cashout-estimate"

type Props = StackScreenProps<RootStackParamList, "CashoutDetails">

const CashoutDetails = ({ navigation, route }: Props) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { bottom } = useSafeAreaInsets()
  const nextButtonStyle = React.useMemo(
    () => [styles.nextButton, { marginBottom: bottom + 10 }],
    [bottom, styles.nextButton],
  )
  const { LL } = useI18nContext()
  const { zeroDisplayAmount } = useDisplayCurrency()
  const { convertMoneyAmount } = usePriceConversion()
  const { toggleActivityIndicator } = useActivityIndicator()

  const { type } = route.params
  const isBridge = type === "bridge"

  const requesting = useRef(false)
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string>()
  // The account picked in "Withdraw to" for this cashout. Unset means the
  // server default (Settings → Bank accounts) applies.
  const [selectedAccountId, setSelectedAccountId] = useState<string>()
  // The picker sheet is rendered at the screen root (see below), so its
  // visibility lives here rather than in the "Withdraw to" card.
  const [pickerVisible, setPickerVisible] = useState(false)
  const [moneyAmount, setMoneyAmount] =
    useState<MoneyAmount<WalletOrDisplayCurrency>>(zeroDisplayAmount)

  const [requestCashout] = useRequestCashoutMutation()
  const [bridgeRequestWithdrawal] = useBridgeRequestWithdrawalMutation()

  const { data: bankAccountsData, loading: bankLoading } = useBankAccountsQuery({
    fetchPolicy: "network-only",
    skip: isBridge,
  })

  const { data: externalAccountsData, loading: bridgeLoading } =
    useBridgeExternalAccountsQuery({
      fetchPolicy: "network-only",
      skip: !isBridge,
    })

  const { data } = useCashoutScreenQuery({
    fetchPolicy: "cache-first",
    returnPartialData: true,
  })

  // The settlement rate the offer will lock (NCB via ERPNext) — NOT the
  // realtimePrice display rate, which is mid-market and overstates the payout.
  const { data: rateData } = useCashoutRateQuery({
    fetchPolicy: "cache-and-network",
    skip: isBridge,
  })

  if (!convertMoneyAmount) {
    return null
  }

  const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)
  const usdBalance = toUsdMoneyAmount(usdWallet?.balance ?? NaN)
  const settlementSendAmount = convertMoneyAmount(moneyAmount, WalletCurrency.Usd)
  const cashoutRate = rateData?.cashoutRate
  // Only preview JMD when the payout will actually settle in JMD — a user
  // whose only cashout account is USD gets a USD payout with no conversion.
  const jmdPayout = selectsJmdPayout(
    bankAccountsData?.me?.bankAccounts ?? [],
    selectedAccountId,
  )
  const estimatedJmdCents =
    !isBridge && jmdPayout && cashoutRate && settlementSendAmount.amount > 0
      ? estimateJmdReceiveCents(
          settlementSendAmount.amount,
          cashoutRate.exchangeRate,
          cashoutRate.feeBasisPoints,
          cashoutRate.maxFeeCents,
        )
      : null
  const accountsLoading = isBridge ? bridgeLoading : bankLoading
  const isValidAmount =
    settlementSendAmount.amount > 0 &&
    settlementSendAmount.amount <= usdBalance.amount &&
    !accountsLoading

  const onNext = async () => {
    if (!isValidAmount || requesting.current) return
    requesting.current = true
    setBusy(true)
    try {
      await requestQuote()
    } catch {
      setErrorMsg(LL.BridgeKyc.genericError())
    } finally {
      // eslint-disable-next-line require-atomic-updates -- the only writer is the request that acquired this lock
      requesting.current = false
      setBusy(false)
    }
  }

  const requestQuote = async () => {
    setErrorMsg(undefined)

    if (!usdWallet) {
      setErrorMsg(LL.common.error())
      return
    }

    if (isBridge) {
      await onBridgeWithdraw()
      return
    }

    const localBankAccounts = bankAccountsData?.me?.bankAccounts ?? []
    const defaultBankAccount = pickDefaultBankAccount(localBankAccounts, {
      selectedId: selectedAccountId,
    })

    if (!defaultBankAccount?.id) {
      setErrorMsg(LL.Cashout.noBankAccountFound())
      return
    }

    toggleActivityIndicator(true)
    try {
      const res = await requestCashout({
        variables: {
          input: {
            bankAccountId: defaultBankAccount.id,
            walletId: usdWallet.id,
            amount: settlementSendAmount.amount,
          },
        },
      })
      if (res.data?.requestCashout.offer) {
        navigation.navigate("CashoutConfirmation", {
          offer: res.data.requestCashout.offer,
          bankAccountId: defaultBankAccount.id,
          bankAccountLabel:
            defaultBankAccount.bankName && defaultBankAccount.accountNumber
              ? `${defaultBankAccount.bankName} ••${String(
                  defaultBankAccount.accountNumber,
                ).slice(-4)}`
              : undefined,
        })
      } else {
        setErrorMsg(res.data?.requestCashout.errors[0]?.message ?? LL.common.error())
      }
    } finally {
      toggleActivityIndicator(false)
    }
  }

  const onBridgeWithdraw = async () => {
    const externalAccounts =
      externalAccountsData?.bridgeExternalAccounts?.flatMap((account) =>
        account ? [account] : [],
      ) ?? []
    const externalAccount = pickDefaultExternalAccount(
      externalAccounts,
      selectedAccountId,
    )

    if (!externalAccount?.id) {
      setErrorMsg(LL.Cashout.noExternalAccountFound())
      return
    }

    toggleActivityIndicator(true)
    try {
      // Backend expects a decimal USD-dollar string (e.g. "10.50"), max 6 decimals.
      const amount = (settlementSendAmount.amount / 100).toFixed(2)
      const requestRes = await bridgeRequestWithdrawal({
        variables: { input: { externalAccountId: externalAccount.id, amount } },
      })

      const requestErrors = requestRes.data?.bridgeRequestWithdrawal.errors
      const withdrawalId = requestRes.data?.bridgeRequestWithdrawal.withdrawal?.id
      if (requestErrors?.length) {
        setErrorMsg(requestErrors[0].message)
        return
      }
      if (!withdrawalId) {
        setErrorMsg(LL.common.error())
        return
      }

      // bridgeRequestWithdrawal only stores a pending record; the user reviews and
      // confirms (bridgeInitiateWithdrawal) on the confirmation screen.
      navigation.navigate("CashoutConfirmation", {
        bridgeWithdrawalId: withdrawalId,
        bridgeAccountLabel: `${
          externalAccount.bankName
        } ••${externalAccount.accountNumberLast4.slice(-4)}`,
      })
    } finally {
      toggleActivityIndicator(false)
    }
  }

  const setAmountToBalancePercentage = (percentage: number) => {
    setMoneyAmount(
      toWalletAmount({
        // Floor to the spendable balance — the raw balance can hold fractional
        // cents, and rounding it up filled an unsendable amount (#696).
        amount: percentageOfBalance(usdBalance.amount, percentage),
        currency: WalletCurrency.Usd,
      }),
    )
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.scrollViewContainer}
        keyboardShouldPersistTaps="handled"
      >
        <CashoutFromWallet usdBalance={usdBalance} />
        <WalletSection>
          <Text type="bl" bold style={styles.amountLabel}>
            {LL.SendBitcoinScreen.amount()}
          </Text>
          <AmountInput
            unitOfAccountAmount={moneyAmount}
            walletCurrency={WalletCurrency.Usd}
            setAmount={setMoneyAmount}
            convertMoneyAmount={convertMoneyAmount}
            minAmount={toUsdMoneyAmount(1)}
            maxAmount={{
              amount: usdBalance.amount,
              currency: WalletCurrency.Usd,
              currencyCode: "USD",
            }}
          />
        </WalletSection>
        <CashoutPercentage setAmountToBalancePercentage={setAmountToBalancePercentage} />
        <View style={styles.withdrawTo}>
          <CashoutWithdrawTo
            source={isBridge ? "bridge" : "local"}
            selectedAccountId={selectedAccountId}
            onOpenPicker={() => setPickerVisible(true)}
          />
        </View>
        {estimatedJmdCents !== null && cashoutRate && (
          <WalletSection style={styles.rateInfo}>
            <Text type="bm" bold>
              {LL.Cashout.estimatedReceive({
                amount: `J$${(estimatedJmdCents / 100).toFixed(2)}`,
              })}
            </Text>
            <Text type="caption" color={colors.grey3}>
              {LL.Cashout.settlementRate({
                rate: `J$${(cashoutRate.exchangeRate / 100).toFixed(2)}`,
              })}
            </Text>
            <Text type="caption" color={colors.grey3}>
              {LL.Cashout.estimatedReceiveNote()}
            </Text>
          </WalletSection>
        )}
        {Boolean(errorMsg) && (
          <Text accessibilityRole="alert" type="bm" color={colors.error}>
            {errorMsg}
          </Text>
        )}
      </ScrollView>
      <PrimaryBtn
        label={LL.common.next()}
        btnStyle={nextButtonStyle}
        disabled={!isValidAmount || busy}
        onPress={onNext}
      />
      {/* Sibling of the ScrollView, directly under <Screen>: the sheet renders
          inline (coverScreen={false}, Fabric/Android freeze — #545) as an
          absoluteFill of its parent, so it must fill the screen, not the card. */}
      <CashoutAccountPicker
        visible={pickerVisible}
        source={isBridge ? "bridge" : "local"}
        selectedAccountId={selectedAccountId}
        onSelectAccount={setSelectedAccountId}
        onManageAccounts={() => navigation.navigate("BankAccounts")}
        onClose={() => setPickerVisible(false)}
      />
    </Screen>
  )
}

export default CashoutDetails

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    scrollViewContainer: {
      padding: g.space.page,
      gap: g.space.xl,
    },
    amountLabel: {
      color: g.color.text,
      fontFamily: g.font.semibold,
      fontVariant: ["tabular-nums"] as "tabular-nums"[],
      marginBottom: g.space.sm,
    },
    withdrawTo: {
      gap: g.space.sm,
    },
    rateInfo: {
      gap: g.space.xs,
    },
    nextButton: {
      marginHorizontal: g.space.page,
    },
  }
})
