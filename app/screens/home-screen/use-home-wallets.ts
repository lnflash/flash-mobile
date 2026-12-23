import { useEffect, useState } from "react"
import { StackNavigationProp } from "@react-navigation/stack"
import { useNavigation } from "@react-navigation/native"

import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useWalletOverviewScreenQuery, WalletCurrency } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { usePersistentStateContext, useSavedBalances } from "@app/store/persistent-state"
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { useI18nContext } from "@app/i18n/i18n-react"
import {
  useAttachedCashuCard,
  useBreez,
  useFlashcard,
  useOpenFlashcard,
  useTapFlashcard,
} from "@app/hooks"
import {
  MoneyAmount,
  toBtcMoneyAmount,
  toSpendableBalance,
  toUsdMoneyAmount,
} from "@app/types/amounts"
import type { KnownCard } from "@app/store/redux/slices/flashcardV2Slice"

/** The card the home screen shows: the attached Cashu card, else the older Flashcard. */
export type HomeCard = {
  kind: "cashu" | "boltcard" | "fedimint"
  design?: string | null
  /** What the card holds, or a word when there is no amount to show. */
  text: string
  /** Opens the card: Card for a BoltCard, the Cashu card's own screen or a tap. */
  open: () => void
  /** Reads the card again: in place for a BoltCard, by a routed tap for a Cashu card. */
  refresh: () => void
}

export type HomeWallets = {
  /**
   * The Cash balance in the display currency, floored to what can be spent.
   * Undefined until a balance has loaded or been remembered, never a made-up
   * "0"; a balance that loaded as zero is a formatted zero (ENG-488).
   */
  cashAmount?: string
  /** The Bitcoin balance, shown in advanced mode only. */
  bitcoinAmount?: string
  /**
   * The Bitcoin balance in the display currency at the current price.
   * Undefined while there is no price: never a cached or zero figure.
   */
  bitcoinDisplayAmount?: string
  showBitcoin: boolean
  openCash: () => void
  openBitcoin: () => void
  card?: HomeCard
}

const grouped = new Intl.NumberFormat("en-US")

/**
 * A remembered display balance, or undefined for none. Earlier builds saved a
 * bare "0" before any balance loaded; a loaded zero always carries a sign or a
 * unit ("$0.00", "0 sats"), so a bare "0" is that placeholder (ENG-488).
 */
const rememberedDisplay = (value: string | undefined): string | undefined =>
  value && value !== "0" ? value : undefined

/**
 * What a Cashu card held when this phone last read it, in the card's unit.
 * Undefined while the mint has not named the unit of a card holding value.
 */
const knownCardAmount = (card: KnownCard): MoneyAmount<WalletCurrency> | undefined => {
  if (card.unit === "sat") return toBtcMoneyAmount(card.lastBalance)
  if (card.unit === "usd") return toUsdMoneyAmount(card.lastBalance)
  return card.lastBalance === 0 ? toBtcMoneyAmount(0) : undefined
}

/**
 * The home screen's balances and card: the old WalletOverview's logic, moved
 * whole. Balances are kept in persistent state so the screen opens on the
 * last known figures, and a figure is only replaced by a real value (ENG-512).
 */
export const useHomeWallets = (): HomeWallets => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const isAuthed = useIsAuthed()
  const { LL } = useI18nContext()
  const { btcWallet } = useBreez()
  const { lnurl, balanceInSats, cashuCard, fedimintCard } = useFlashcard()
  // One rule for the card and the Settings row, and every tap routed by what
  // was tapped (ENG-616): see app/hooks/use-tap-flashcard.ts. The BoltCard's
  // refresh reads it again in place; a Cashu card tapped on it opens its own
  // screen.
  const openFlashcard = useOpenFlashcard()
  const refreshFlashcard = useTapFlashcard({ openBoltCard: false })
  // The Cashu card attached to the app, with the balance it held at its last
  // read; none when no card is attached, even if the phone remembers others.
  const attachedCashuCard = useAttachedCashuCard()
  const tapFlashcard = useTapFlashcard()

  const { persistentState, updateState } = usePersistentStateContext()
  const savedBalances = useSavedBalances()
  const { formatMoneyAmount, displayCurrency, moneyAmountToDisplayCurrencyString } =
    useDisplayCurrency()

  const { data } = useWalletOverviewScreenQuery({
    fetchPolicy: "network-only",
    skip: !isAuthed,
  })

  // Each figure starts from the last one remembered, or undefined when there is
  // none: a balance that has not loaded is blank on Home, never 0 (ENG-488).
  const [btcBalance, setBtcBalance] = useState<string | undefined>(
    savedBalances.btcBalance || undefined,
  )
  const [btcDisplayBalance, setBtcDisplayBalance] = useState<string | undefined>(
    rememberedDisplay(savedBalances.btcDisplayBalance),
  )
  const [cashBalance, setCashBalance] = useState<string | undefined>(
    savedBalances.cashBalance || undefined,
  )
  const [cashDisplayBalance, setCashDisplayBalance] = useState<string | undefined>(
    rememberedDisplay(savedBalances.cashDisplayBalance),
  )
  const [cardDisplayBalance, setCardDisplayBalance] = useState<string | undefined>(
    savedBalances.cardDisplayBalance || undefined,
  )

  useEffect(() => {
    if (
      savedBalances.btcDisplayBalance !== btcDisplayBalance ||
      savedBalances.cashDisplayBalance !== cashDisplayBalance ||
      savedBalances.btcBalance !== btcBalance ||
      savedBalances.cashBalance !== cashBalance ||
      savedBalances.cardDisplayBalance !== cardDisplayBalance
    ) {
      updateState((state) => {
        if (state)
          return {
            ...state,
            btcDisplayBalance,
            cashDisplayBalance,
            btcBalance,
            cashBalance,
            cardDisplayBalance,
          }
        return undefined
      })
    }
  }, [btcDisplayBalance, cashDisplayBalance, btcBalance, cashBalance, cardDisplayBalance])

  useEffect(() => {
    if (isAuthed) formatBalance()
  }, [
    isAuthed,
    data?.me?.defaultAccount?.wallets,
    btcWallet?.balance,
    balanceInSats,
    displayCurrency,
    // recompute once price conversion becomes ready so the balance isn't stuck blank/stale (ENG-512)
    moneyAmountToDisplayCurrencyString,
  ])

  const formatBalance = () => {
    // Balances here are display-only: floor to whole spendable minor units so
    // the screen never shows money the user can't send (#690).
    const extBtcWalletBalance = toSpendableBalance(
      toBtcMoneyAmount(btcWallet?.balance ?? NaN),
    )
    const btcAmount = formatMoneyAmount({ moneyAmount: extBtcWalletBalance })
    const btcDisplay = moneyAmountToDisplayCurrencyString({
      moneyAmount: extBtcWalletBalance,
    })
    // Only overwrite once we have a real value. On a fresh login the wallet
    // query can resolve before price conversion is ready (or the Cash wallet
    // is briefly missing mid USD→USDT cutover); writing the resulting
    // ""/undefined would clobber the balance and show a blank (ENG-512).
    if (btcAmount) setBtcBalance(btcAmount)
    if (btcDisplay) setBtcDisplayBalance(btcDisplay)

    if (data) {
      const extUsdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)
      const extUsdWalletBalance = toSpendableBalance(
        toUsdMoneyAmount(extUsdWallet?.balance ?? NaN),
      )
      const cashAmount = formatMoneyAmount({ moneyAmount: extUsdWalletBalance })
      const cashDisplay = moneyAmountToDisplayCurrencyString({
        moneyAmount: extUsdWalletBalance,
      })
      if (cashAmount) setCashBalance(cashAmount)
      if (cashDisplay) setCashDisplayBalance(cashDisplay)
    }

    // The Flashcard balance comes from the (cached) card HTML via useFlashcard
    // and runs through the same price conversion: guard it identically so a
    // linked card never flips to "Add Flashcard" mid-load (ENG-512).
    const cardDisplay = moneyAmountToDisplayCurrencyString({
      moneyAmount: toBtcMoneyAmount(balanceInSats ?? NaN),
    })
    if (cardDisplay) setCardDisplayBalance(cardDisplay)
  }

  const navigateHandler = (activeTab: string) => {
    if (persistentState.isAdvanceMode) {
      navigation.navigate("TransactionHistoryTabs", {
        initialRouteName: activeTab,
      })
    } else {
      navigation.navigate(activeTab as never)
    }
  }

  // The card read this session opens at once; otherwise a tap reads it.
  const currentCashuCard =
    cashuCard?.pubkey === attachedCashuCard?.pubkey ? cashuCard : undefined
  const openCashuCard = () =>
    currentCashuCard ? navigation.navigate("FlashcardV2") : tapFlashcard()

  const cashuCardAmount = attachedCashuCard && knownCardAmount(attachedCashuCard)
  const cashuCardInDisplay =
    cashuCardAmount &&
    moneyAmountToDisplayCurrencyString({ moneyAmount: cashuCardAmount })
  // Before the price arrives, and for a unit the mint has not named, the card
  // shows its own figure. A card of an older protocol (0.x) shows no amount
  // this app could act on: it needs an update (ENG-675).
  const cashuCardOwn = (card: KnownCard): string => {
    if (card.needsUpdate) return LL.FlashcardV2.needsUpdateShort()
    return cashuCardAmount
      ? formatMoneyAmount({ moneyAmount: cashuCardAmount })
      : LL.FlashcardV2.unitUnknown({ amount: grouped.format(card.lastBalance) })
  }

  // The attached Cashu card takes the place; the older Flashcard shows when no
  // Cashu card is attached. Both stay in Settings.
  let card: HomeCard | undefined
  if (fedimintCard) {
    card = {
      kind: "fedimint",
      text: "Fedimint Card",
      open: () => navigation.navigate("FedimintCard"),
      refresh: tapFlashcard,
    }
  } else if (attachedCashuCard) {
    card = {
      kind: "cashu",
      design:
        currentCashuCard?.design === undefined
          ? attachedCashuCard.design
          : currentCashuCard.design,
      text:
        (!attachedCashuCard.needsUpdate && cashuCardInDisplay) ||
        cashuCardOwn(attachedCashuCard),
      open: openCashuCard,
      refresh: tapFlashcard,
    }
  } else if (lnurl) {
    card = {
      kind: "boltcard",
      text: cardDisplayBalance || LL.HomeScreen.addFlashcard(),
      open: openFlashcard,
      refresh: refreshFlashcard,
    }
  }

  // Live only, unlike the persisted figures above: a stale conversion under a
  // fresh sats balance would show a wrong amount, and no price means no line.
  const bitcoinDisplayAmount =
    moneyAmountToDisplayCurrencyString({
      moneyAmount: toSpendableBalance(toBtcMoneyAmount(btcWallet?.balance ?? NaN)),
    }) || undefined

  return {
    cashAmount: cashDisplayBalance,
    bitcoinAmount: btcBalance,
    bitcoinDisplayAmount,
    showBitcoin: Boolean(persistentState.isAdvanceMode),
    openCash: () => navigateHandler("USDTransactionHistory"),
    openBitcoin: () => navigateHandler("BTCTransactionHistory"),
    card,
  }
}
