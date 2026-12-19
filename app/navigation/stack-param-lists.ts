import { DisplayCurrency, MoneyAmount, WalletOrDisplayCurrency } from "@app/types/amounts"
import { AuthenticationScreenPurpose, PinScreenPurpose } from "../utils/enum"
import {
  CashoutOffer,
  PhoneCodeChannelType,
  TransactionFragment,
  WalletCurrency,
} from "@app/graphql/generated"
import type { Payment, DepositInfo } from "@breeztech/breez-sdk-spark-react-native"
import { EarnSectionType } from "@app/screens/earns-screen/sections"
import { PaymentDetail } from "@app/screens/send-bitcoin-screen/payment-details/index.types"
import {
  PaymentDestination,
  ReceiveDestination,
} from "@app/screens/send-bitcoin-screen/payment-destination/index.types"
import { WalletDescriptor } from "@app/types/wallets"
import _Map from "@app/assets/icons-redesign/map.svg"
import { Event } from "nostr-tools"
import { NavigatorScreenParams } from "@react-navigation/native"
import type { IdentitySide } from "@app/store/redux/slices/accountUpgradeSlice"

export type RootStackParamList = {
  Reconciliation: { from: string; to: string }
  getStarted: undefined
  UsernameSet?: { insideApp?: boolean }
  Welcome: undefined
  liteDeviceAccount: {
    appCheckToken: string
  }
  developerScreen: undefined
  authenticationCheck: undefined
  authentication: {
    screenPurpose: AuthenticationScreenPurpose
    isPinEnabled: boolean
  }
  pin: { screenPurpose: PinScreenPurpose; callback?: () => void }
  Primary: NavigatorScreenParams<PrimaryStackParamList> | undefined
  earnsSection: { section: EarnSectionType }
  earnsQuiz: { id: string }
  scanningQRCode?: { swapAddress: string; amount: number; fee: number; feeType: string }
  settings: undefined
  addressScreen: undefined
  BankAccounts: undefined
  // One form, two modes: add a Jamaican (JMD) account, or edit an existing one.
  EditBankAccount:
    | { mode: "add" }
    | {
        mode?: "edit"
        accountId: string
        bankName: string
        bankBranch: string
        accountType: string
        accountNumber: string
        currency: string
      }
  defaultWallet: undefined
  theme: undefined
  sendBitcoinDestination: {
    payment?: string
    username?: string
  }
  cardScreen: {
    reloadlnurl?: string
  }
  sendBitcoinDetails: {
    paymentDestination: PaymentDestination
    flashUserAddress?: string
    isFromFlashcard?: boolean
    invoiceAmount?: MoneyAmount<WalletCurrency>
    /** Set only by the eCash Card order screen's hand-off (useCardOrderPay). */
    cardOrderHandOff?: boolean
  }
  sendBitcoinConfirmation: {
    paymentDetail: PaymentDetail<WalletCurrency>
    flashUserAddress?: string
    selectedFeeType?: "fast" | "medium" | "slow"
    invoiceAmount?: MoneyAmount<WalletCurrency>
    /** Set only by the eCash Card order screen's hand-off (useCardOrderPay). */
    cardOrderHandOff?: boolean
  }
  conversionDetails: undefined
  conversionConfirmation: {
    moneyAmount: MoneyAmount<WalletOrDisplayCurrency>
    sendingFee: number
    receivingFee: number
    lnInvoice: string
    fromWalletCurrency: WalletCurrency
    /**
     * Part amounts in Cash wallet cents when the details screen planned a
     * split Cash-to-Bitcoin swap. The fees above are then an estimate from the
     * first part, and `lnInvoice` is that part's invoice, which the run does
     * not pay: every part of a split gets a fresh one.
     */
    parts?: number[]
  }
  conversionSuccess: { pending?: boolean } | undefined
  /** A Cash-to-Bitcoin swap being run, in one payment or several. */
  conversionProgress: {
    /** Part amounts in Cash wallet cents (planSwapParts). */
    parts: number[]
    /** The invoice the review screen prepared, paid as is by a one-part swap. */
    prepared?: { lnInvoice: string; cents: number; feeCents: number }
  }
  sendBitcoinSuccess: {
    unitOfAccountAmount: MoneyAmount<WalletOrDisplayCurrency>
    walletCurrency: WalletCurrency
    /** The Cash Account's debit for an amount fixed in sats (cashDebitForFixedSats). */
    cashDebitAmount?: MoneyAmount<WalletCurrency>
    invoiceAmount?: MoneyAmount<WalletCurrency>
    onSuccessAddContact?: () => void
    /** Set only by the eCash Card order screen's hand-off (useCardOrderPay). */
    cardOrderHandOff?: boolean
  }
  language: undefined
  currency: undefined
  security: {
    mIsBiometricsEnabled: boolean
    mIsPinEnabled: boolean
  }
  lnurl: { username: string }
  sectionCompleted: { amount: number; sectionTitle: string }
  priceHistory: undefined
  // The assistant's thread (ENG-689): registered always, opened from the
  // home screen only while assistantEnabled is on.
  askFlash: undefined
  receiveUsdt: undefined
  usdtSend: { address: string }
  usdtSendDetail: { quoteId?: string; sendId?: string }
  receiveBitcoin: undefined
  flashcardTopup: { flashcardLnurl: string }
  redeemBitcoinDetail: {
    receiveDestination: ReceiveDestination
  }
  redeemBitcoinResult: {
    callback: string
    domain: string
    k1: string
    defaultDescription: string
    minWithdrawableSatoshis: MoneyAmount<WalletCurrency>
    maxWithdrawableSatoshis: MoneyAmount<WalletCurrency>
    receivingWalletDescriptor: WalletDescriptor<WalletCurrency>
    unitOfAccountAmount: MoneyAmount<WalletOrDisplayCurrency>
    settlementAmount: MoneyAmount<WalletCurrency>
    displayAmount: MoneyAmount<DisplayCurrency>
    usdAmount: MoneyAmount<WalletCurrency>
    lnurl: string
  }
  phoneFlow?: NavigatorScreenParams<PhoneValidationStackParamList>
  phoneRegistrationInitiate: undefined
  makeNostrPost: undefined
  postSuccess: { postContent: string; userNpub: string; event: Event }
  contactDetails: { contactPubkey: string }
  irisBrowser: { initialUrl?: string } | undefined
  phoneRegistrationValidate: {
    phone: string
    channel: PhoneCodeChannelType
  }
  transactionDetail: { tx: TransactionFragment }
  breezTransactionDetail: { payment: Payment }
  TransactionHistoryTabs?: { initialRouteName?: string } | undefined
  USDTransactionHistory: undefined
  BTCTransactionHistory: undefined
  transactionHistory?: undefined
  Earn: undefined
  Card: undefined
  /** The Visa card screen: start, identity check, making, and the card. */
  VisaCard: undefined
  /** The Visa card's whole purchase history; opened only from the card screen. */
  VisaCardHistory: undefined
  /** Every state of the Visa card screen from fixtures; developer screen, test servers only. */
  VisaCardGallery: undefined
  /** The More islands in fixed states; developer screen, test servers only. */
  MoreIslandsGallery: undefined
  /** The Cashu card screen (ENG-616). Reads the card from FlashcardContext. */
  FlashcardV2: undefined
  /**
   * The embedded eCash Card order page; with orderId, that order's status
   * page (opened from My card orders).
   */
  CardOrder: { checkOrder?: boolean; orderId?: string } | undefined
  /** The eCash Card orders placed from this phone, kept on the phone only. */
  CardOrders: undefined
  FedimintCard: undefined
  /**
   * Set (a card with no PIN yet) or change the Cashu card's PIN, as its owner
   * (card protocol 2.0, ENG-675). Both end in a tap; the PIN itself never
   * leaves the screen's local state.
   */
  FlashcardV2Pin: { mode: "set" | "change" }
  /** Set up a Cashu card with no owner: this phone becomes its owner (ENG-675). */
  FlashcardV2Setup: undefined
  /** A card with a PIN and no owner, reset by its PIN (spec/APDU.md RESET_CARD). */
  FlashcardV2Reset: undefined
  /** The owner's limits on a Cashu card this phone owns (ENG-675). */
  FlashcardV2Limits: undefined
  /** A saved top-up to resume, or none to start one. */
  FlashcardV2TopUp:
    | {
        topUpId?: string
        suggestedAmount?: MoneyAmount<WalletOrDisplayCurrency>
      }
    | undefined
  Map: undefined
  accountScreen: undefined
  notificationSettingsScreen: undefined
  transactionLimitsScreen: undefined
  emailRegistrationInitiate: undefined
  emailRegistrationValidate: { email: string; emailRegistrationId: string }
  emailLoginInitiate: undefined
  emailLoginValidate: { email: string; emailLoginId: string }
  totpRegistrationInitiate: undefined
  totpRegistrationValidate: { totpRegistrationId: string }
  totpLoginValidate: { authToken: string }
  BackupOptions: undefined
  BackupStart: undefined
  BackupSeedPhrase: undefined
  BackupDoubleCheck: undefined
  BackupVerify: undefined
  BackupComplete: undefined
  BackupShowSeedPhrase: undefined
  ImportWallet: { insideApp?: boolean }
  ImportWalletOptions: { insideApp?: boolean } | undefined
  UnclaimedDepositsList: undefined
  UnclaimedDepositDetails: { deposit: DepositInfo }
  RefundDeposit: { deposit: DepositInfo }
  CashoutDetails: { type: "local" | "bridge" }
  CashoutConfirmation: // bankAccountId: the account the offer was requested for ("Withdraw to").
  | { offer: CashoutOffer; bankAccountId?: string; bankAccountLabel?: string }
    | {
        bridgeWithdrawalId: string
        bridgeAccountLabel?: string
      }
  CashoutSuccess:
    | {
        total: string
        fee?: string
        payout?: string
        estimated?: boolean
        accountLabel?: string
      }
    | undefined
  EditNostrProfile: undefined
  NostrSettingsScreen: undefined
  Contacts: undefined
  SignInViaQRCode: undefined
  Nip29GroupChat: { groupId: string }
  InviteFriend: undefined
  MyReferrals: undefined
  InviteFriendSuccess?: {
    contact: string
    method: string
  }
  AccountType: undefined
  PersonalInformation: undefined
  BusinessInformation: undefined
  BankInformation: undefined
  Validation: {
    phone: string
    channel: PhoneCodeChannelType
  }
  // ENG-608 identity capture. `resubmit` is set when a reviewer sent the
  // request back: progress steps are hidden and IdentityReview submits directly.
  IdentityDocumentType: { resubmit?: boolean } | undefined
  IdentityCapture: {
    side: IdentitySide
    resubmit?: boolean
    /** Set when retaking one side from IdentityReview. */
    returnToReview?: boolean
  }
  IdentityReview: { resubmit?: boolean } | undefined
  AccountUpgradeSuccess: { resubmitted?: boolean } | undefined
  // Featured profile WebView entry
  FeaturedProfileView: { entryPoint: "search" | "long_press" | "profile" }
  BridgeKycWebView: {
    tosLink: string
    kycLink: string
  }
  BridgeExternalAccountWebView: {
    linkUrl: string
  }
  BridgeAddExternalAccount: { returnTo?: "BankAccounts" } | undefined
  TopupCashout: undefined
  TopupDetails: { paymentType: "card" | "bankTransfer" | "bridge" }
  BankTransfer: {
    amount: number
    wallet: string
    paymentType: "bankTransfer" | "bridge"
  }
  CardPayment: {
    amount: number
    wallet: string
  }
  paymentSuccess: {
    amount: number
    wallet: string
    // The server-issued checkout id, used to ask what actually became of the
    // payment. Undefined for a legacy device-built link, which has no id — that
    // case resolves to "received, crediting" rather than claiming a deposit.
    checkoutId?: string
  }
}

export type ChatStackParamList = {
  chatList: undefined
  chatDetail: { chat: Chat; giftwraps: Event[] }
  sendBitcoinDestination: { username: string }
  transactionDetail: { txid: string }
  messages: { groupId: string }
  contactDetails: { contactPubkey: string }
  makeNostrPost: undefined
}

export type ContactStackParamList = {
  contactList: undefined
  contactDetail: { contact: Contact }
  phoneFlow: undefined
  sendBitcoinDestination: { username: string }
  transactionDetail: { txid: string }
}

export type PhoneValidationStackParamList = {
  Primary: undefined
  phoneLoginInitiate: undefined
  phoneLoginValidate: {
    phone: string
    channel: PhoneCodeChannelType
    mnemonicKey?: string
    nsec?: string
  }
  authentication: {
    screenPurpose: AuthenticationScreenPurpose
  }
  Home: undefined
  totpLoginValidate: { authToken: string }
  authenticationCheck: undefined
}

export type PrimaryStackParamList = {
  Home: undefined
  Contacts: undefined
  Chat: NavigatorScreenParams<ChatStackParamList>
  Card: undefined
  Map: undefined
  Earn: undefined
  Scan: undefined
}
