import { createBottomTabNavigator } from "@react-navigation/bottom-tabs"
import { createNativeStackNavigator } from "@react-navigation/native-stack"
import { getFocusedRouteNameFromRoute } from "@react-navigation/native"
import * as React from "react"

import {
  AuthenticationCheckScreen,
  AuthenticationScreen,
  UsernameSet,
  Welcome,
} from "../screens/authentication-screen"
import { PinScreen } from "../screens/authentication-screen/pin-screen"
import { ContactsDetailScreen, ContactsScreen } from "../screens/contacts-screen"
import {
  CardScreen,
  FedimintCardScreen,
  FlashcardTopup,
  FlashcardV2LimitsScreen,
  FlashcardV2PinScreen,
  FlashcardV2ResetScreen,
  FlashcardV2SetupScreen,
  FlashcardV2TopUpScreen,
  FlashcardV2Screen,
} from "../screens/card-screen"
import { CardOrderRoute, CardOrdersRoute } from "@app/screens/card-order"
import { ChatList } from "@app/screens/chat"
import { DeveloperScreen } from "../screens/developer-screen"
import { EarnQuiz, EarnSection } from "../screens/earns-screen"
import { SectionCompleted } from "../screens/earns-screen/section-completed"
import { GetStartedScreen } from "../screens/get-started-screen"
import { HomeScreen } from "../screens/home-screen"
import { MapScreen } from "../screens/map-screen/map-screen"
import { PriceHistoryScreen } from "../screens/price/price-history-screen"
// The one import the app makes from app/assistant (ENG-689): the module
// boundary spec allows this file this specifier, and nothing else.
import { AskFlashGate } from "@app/assistant/ui"
import { assistantInThisBuild } from "@app/config/assistant-dev-override"
import { FloatingTabBar, TabSymbol } from "@app/components/style-guide"
import { startDirectoryRefresh } from "@app/components/map-screen/world-directory"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import {
  ConversionConfirmationScreen,
  ConversionDetailsScreen,
  ConversionProgressScreen,
  ConversionSuccessScreen,
} from "@app/screens/conversion-flow"
import {
  EmailLoginInitiateScreen,
  EmailLoginValidateScreen,
} from "@app/screens/email-login-screen"
import {
  EmailRegistrationInitiateScreen,
  EmailRegistrationValidateScreen,
} from "@app/screens/email-registration-screen"
import { GaloyAddressScreen } from "@app/screens/galoy-address-screen"
import {
  PhoneLoginInitiateScreen,
  PhoneLoginValidationScreen,
} from "@app/screens/phone-auth-screen"
import { PhoneRegistrationInitiateScreen } from "@app/screens/phone-auth-screen/phone-registration-input"
import { PhoneRegistrationValidateScreen } from "@app/screens/phone-auth-screen/phone-registration-validation"
import { AccountScreen } from "@app/screens/settings-screen/account"
import { DefaultWalletScreen } from "@app/screens/settings-screen/default-wallet"
import { DisplayCurrencyScreen } from "@app/screens/settings-screen/display-currency-screen"
import { ThemeScreen } from "@app/screens/settings-screen/theme-screen"
import { TransactionLimitsScreen } from "@app/screens/settings-screen/transaction-limits-screen"
import {
  TotpLoginValidateScreen,
  TotpRegistrationInitiateScreen,
  TotpRegistrationValidateScreen,
} from "@app/screens/totp-screen"
import { makeStyles, useTheme } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { ScanningQRCodeScreen } from "../screens/send-bitcoin-screen"
import { SettingsScreen } from "../screens/settings-screen"
import { BankAccountsScreen } from "@app/screens/settings-screen/bank-accounts/bank-accounts-screen"
import { EditBankAccountScreen } from "@app/screens/settings-screen/bank-accounts/edit-bank-account-screen"
import { LanguageScreen } from "../screens/settings-screen/language-screen"
import { SecurityScreen } from "../screens/settings-screen/security-screen"
import { TransactionDetailScreen } from "../screens/transaction-detail-screen"
import { BreezTransactionDetailScreen } from "../screens/transaction-detail-screen/breez-transaction-detail-screen"
import {
  ChatStackParamList,
  ContactStackParamList,
  PhoneValidationStackParamList,
  PrimaryStackParamList,
  RootStackParamList,
} from "./stack-param-lists"
import {
  BackupSeedPhrase,
  BackupShowSeedPhrase,
  BackupVerify,
  BackupOptions,
} from "@app/screens/backup-screen"
import {
  ImportWalletOptions,
  ImportWallet,
  SignInViaQRCode,
} from "@app/screens/import-wallet-screen"
import {
  TransactionHistoryTabs,
  USDTransactionHistory,
} from "@app/screens/transaction-history"
import {
  InviteFriend,
  InviteFriendSuccess,
  MyReferrals,
} from "@app/screens/invite-friend"
import {
  VisaCardScreen,
  VisaCardGalleryScreen,
  VisaCardHistoryScreen,
} from "@app/screens/visa-card-screen"
import { MoreIslandsGalleryScreen } from "@app/screens/home-screen/more-islands-gallery"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { NotificationSettingsScreen } from "@app/screens/settings-screen/notifications-screen"
import { ReconciliationReport } from "@app/screens/reports"
import {
  UnclaimedDepositsList,
  UnclaimedDepositDetails,
  RefundDeposit,
} from "@app/screens/unclaimed-deposit-flow"
import { Messages } from "@app/screens/chat/messages"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import NotificationBadge from "./notification-badge"
import { appHeader } from "./app-header"
import { ReturnGuard, useReturnGuard } from "./return-guard"

import { NostrSettingsScreen } from "@app/screens/settings-screen/nostr-settings/nostr-settings-screen"
import { SupportGroupChatScreen } from "@app/screens/chat/GroupChat/SupportGroupChat"
import {
  PersonalInformation,
  BusinessInformation,
  BankInformation,
  AccountType,
  Validation,
  IdentityDocumentType,
  IdentityCapture,
  IdentityReview,
  Success,
} from "@app/screens/account-upgrade-flow"
import { FeaturedProfileView } from "@app/screens/featured-profile-view"
import {
  BankTransfer,
  BridgeKycWebView,
  BridgeExternalAccountWebView,
  BridgeAddExternalAccount,
  TopupDetails,
  TopupCashout,
  CardPayment,
  CashoutDetails,
  CashoutConfirmation,
  CashoutSuccess,
  PaymentSuccessScreen,
} from "@app/screens/topup-cashout-flow"

const useStyles = makeStyles(({ colors }) => ({
  bottomNavigatorStyle: {
    minHeight: 60,
    paddingTop: 4,
    backgroundColor: colors.white,
    borderTopColor: colors.grey4,
  },
}))

const useStackAppearance = () => {
  const guide = useStyleGuide()
  const page = { backgroundColor: guide.color.page }
  return {
    ...appHeader,
    contentStyle: page,
    headerStyle: page,
    headerTintColor: guide.color.text,
    headerTitleStyle: {
      color: guide.color.text,
      fontFamily: guide.font.semibold,
      fontWeight: "normal" as const,
    },
    headerBackTitleStyle: { fontFamily: guide.font.medium },
    headerShadowVisible: false,
  }
}

// Native stacks: the system draws the transitions, so they stay smooth while
// JavaScript is busy. On Android the header is still the app's own (app-header),
// and moves with its screen. No screen uses `presentation: "modal"`: on iOS that puts
// the screen above everything drawn beside the navigator (toasts, the card scan
// sheet, the update gate), so screens that rise do it as an ordinary push.
const RootNavigator = createNativeStackNavigator<RootStackParamList>()

// Bridge's hosted pages are white in both themes, and so is the strip above them.
const BRIDGE_PAGE_FIELD = "#FFFFFF"

// A screen that is not part of a launch is given as `getComponent={() => X}`,
// not `component={X}`, so its file, and what only it uses, is read when it is
// first opened. Metro does that for a named import (inlineRequires, see
// metro.config.js) but runs a default import at once, hence these.
/* eslint-disable @typescript-eslint/no-var-requires */
const usdtReceiveScreen = () =>
  require("@app/screens/usdt-receive/usdt-receive-screen").default
const usdtSendScreen = () => require("@app/screens/usdt-send/usdt-send-screen").default
const usdtSendDetailScreen = () =>
  require("@app/screens/usdt-send/usdt-send-detail-screen").default
const receiveScreen = () =>
  require("@app/screens/receive-bitcoin-screen/receive-screen").default
const redeemBitcoinDetailScreen = () =>
  require("@app/screens/redeem-lnurl-withdrawal-screen/redeem-bitcoin-detail-screen")
    .default
const redeemBitcoinResultScreen = () =>
  require("@app/screens/redeem-lnurl-withdrawal-screen/redeem-bitcoin-result-screen")
    .default
const sendBitcoinConfirmationScreen = () =>
  require("@app/screens/send-bitcoin-screen/send-bitcoin-confirmation-screen").default
const sendBitcoinDestinationScreen = () =>
  require("@app/screens/send-bitcoin-screen/send-bitcoin-destination-screen").default
const sendBitcoinDetailsScreen = () =>
  require("@app/screens/send-bitcoin-screen/send-bitcoin-details-screen").default
const sendBitcoinSuccessScreen = () =>
  require("@app/screens/send-bitcoin-screen/send-bitcoin-success-screen").default
const editNostrProfileScreen = () =>
  require("@app/screens/edit-nostr-profile/edit-nostr-profile").default
const contactDetailsScreen = () =>
  require("@app/screens/chat/contactDetailsScreen").default
const contacts = () => require("@app/screens/chat/contacts").default
const makeNostrPost = () => require("@app/screens/social/post").default
const irisBrowser = () => require("@app/screens/social/iris-browser").default
/* eslint-enable @typescript-eslint/no-var-requires */

export const RootStack = () => {
  const { persistentState } = usePersistentStateContext()
  const { LL } = useI18nContext()
  const { colors } = useTheme().theme
  const stackAppearance = useStackAppearance()
  const insets = useSafeAreaInsets()
  const { screenListeners, isReturning } = useReturnGuard()
  const isAuthed = useIsAuthed()

  // For a screen that rises with no header and leaves the status bar to the
  // navigator (`<Screen unsafe>`): it starts below the status bar, over `field`.
  const risingBelowStatusBar = (field: string) => ({
    headerShown: false,
    animation: "slide_from_bottom" as const,
    contentStyle: { backgroundColor: field, paddingTop: insets.top },
  })

  // Check if intro screen is displayed twice.
  const initialRouteName = isAuthed ? "authenticationCheck" : "getStarted"

  return (
    <ReturnGuard isReturning={isReturning}>
      <RootNavigator.Navigator
        screenListeners={screenListeners}
        initialRouteName={initialRouteName}
        screenOptions={{
          gestureEnabled: true,
          headerBackTitle: LL.common.back(),
          ...stackAppearance,
        }}
      >
        {/* Intro Screen route */}
        <RootNavigator.Screen
          name="Reconciliation"
          getComponent={() => ReconciliationReport}
          options={{ headerShown: true, title: LL.reports.reconciliation() }}
        />
        <RootNavigator.Screen
          name="getStarted"
          component={GetStartedScreen}
          options={{ headerShown: false, animation: "none" }}
        />
        <RootNavigator.Screen
          name="UsernameSet"
          getComponent={() => UsernameSet}
          options={{ headerShown: false, animation: "none" }}
        />
        <RootNavigator.Screen
          name="Welcome"
          getComponent={() => Welcome}
          options={{ headerShown: false, animation: "none" }}
        />
        <RootNavigator.Screen
          name="authenticationCheck"
          component={AuthenticationCheckScreen}
          options={{ headerShown: false, animation: "none" }}
        />
        <RootNavigator.Screen
          name="authentication"
          component={AuthenticationScreen}
          options={{ headerShown: false, animation: "none" }}
        />
        <RootNavigator.Screen
          name="pin"
          component={PinScreen}
          options={{ headerShown: false }}
        />
        <RootNavigator.Screen
          name="Primary"
          component={PrimaryNavigator}
          options={{
            headerShown: false,
            animation: "none",
            title: LL.PrimaryScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="scanningQRCode"
          getComponent={() => ScanningQRCodeScreen}
          options={{
            title: LL.ScanningQRCodeScreen.title(),
            headerShown: false,
            animation: "slide_from_right",
          }}
        />
        <RootNavigator.Screen
          name="sendBitcoinDestination"
          getComponent={sendBitcoinDestinationScreen}
          options={{
            title: persistentState.isAdvanceMode
              ? LL.SendBitcoinScreen.title()
              : LL.SendBitcoinScreen.send(),
          }}
        />
        <RootNavigator.Screen
          name="sendBitcoinDetails"
          getComponent={sendBitcoinDetailsScreen}
          options={{
            title: persistentState.isAdvanceMode
              ? LL.SendBitcoinScreen.title()
              : LL.SendBitcoinScreen.send(),
          }}
        />
        <RootNavigator.Screen
          name="sendBitcoinConfirmation"
          getComponent={sendBitcoinConfirmationScreen}
          options={{
            title: persistentState.isAdvanceMode
              ? LL.SendBitcoinScreen.title()
              : LL.SendBitcoinScreen.send(),
          }}
        />
        <RootNavigator.Screen
          name="sendBitcoinSuccess"
          getComponent={sendBitcoinSuccessScreen}
          options={{
            headerShown: false,
          }}
        />
        <RootNavigator.Screen
          name="receiveUsdt"
          getComponent={usdtReceiveScreen}
          options={{ title: "Receive USDT" }}
        />
        <RootNavigator.Screen
          name="usdtSend"
          getComponent={usdtSendScreen}
          options={{ title: LL.UsdtSend.title() }}
        />
        <RootNavigator.Screen
          name="usdtSendDetail"
          getComponent={usdtSendDetailScreen}
          options={{ title: LL.UsdtSend.detailTitle() }}
        />
        <RootNavigator.Screen
          name="receiveBitcoin"
          getComponent={receiveScreen}
          options={{
            title: LL.ReceiveScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="flashcardTopup"
          getComponent={() => FlashcardTopup}
          options={{
            title: LL.ReceiveScreen.topupFlashcard(),
          }}
        />
        <RootNavigator.Screen
          name="redeemBitcoinDetail"
          getComponent={redeemBitcoinDetailScreen}
          options={{
            title: LL.RedeemBitcoinScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="redeemBitcoinResult"
          getComponent={redeemBitcoinResultScreen}
          options={{
            title: LL.RedeemBitcoinScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="conversionDetails"
          getComponent={() => ConversionDetailsScreen}
          options={{
            title: LL.ConversionDetailsScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="conversionConfirmation"
          getComponent={() => ConversionConfirmationScreen}
          options={{
            title: LL.ConversionConfirmationScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="conversionProgress"
          getComponent={() => ConversionProgressScreen}
          options={{
            headerShown: false,
            // A swipe back would leave a payment in flight with no screen.
            gestureEnabled: false,
            title: LL.ConversionProgressScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="conversionSuccess"
          getComponent={() => ConversionSuccessScreen}
          options={{
            headerShown: false,
            title: LL.ConversionSuccessScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="earnsSection"
          getComponent={() => EarnSection}
          options={{
            animation: "slide_from_right",
            headerStyle: { backgroundColor: colors?._gold },
            headerTintColor: colors._black,
            headerTitleStyle: {
              fontWeight: "bold",
              fontSize: 18,
            },
          }}
        />
        <RootNavigator.Screen
          name="earnsQuiz"
          getComponent={() => EarnQuiz}
          options={{
            headerShown: false,
            animation: "slide_from_bottom",
          }}
        />
        <RootNavigator.Screen
          name="settings"
          getComponent={() => SettingsScreen}
          options={() => ({
            title: LL.SettingsScreen.title(),
          })}
        />
        <RootNavigator.Screen
          name="NostrSettingsScreen"
          getComponent={() => NostrSettingsScreen}
          options={{
            title: LL.SettingsScreen.showNostrSecret() || "Chat Settings",
            headerBackTitleVisible: false,
          }}
        />
        <RootNavigator.Screen
          name="Contacts"
          getComponent={contacts}
          options={{ title: "Contacts" }}
        />
        <RootNavigator.Screen
          name="addressScreen"
          getComponent={() => GaloyAddressScreen}
          options={() => ({
            title: "",
          })}
        />
        <RootNavigator.Screen
          name="BankAccounts"
          getComponent={() => BankAccountsScreen}
          options={{ title: LL.BankAccountsScreen.title() }}
        />
        <RootNavigator.Screen
          name="EditBankAccount"
          getComponent={() => EditBankAccountScreen}
          options={({ route }) => ({
            title:
              route.params.mode === "add"
                ? LL.BankAccountsScreen.addTitle()
                : LL.BankAccountsScreen.editTitle(),
          })}
        />
        <RootNavigator.Screen
          name="defaultWallet"
          getComponent={() => DefaultWalletScreen}
          options={() => ({
            title: LL.DefaultWalletScreen.title(),
          })}
        />
        <RootNavigator.Screen
          name="theme"
          getComponent={() => ThemeScreen}
          options={() => ({
            title: LL.ThemeScreen.title(),
          })}
        />
        <RootNavigator.Screen
          name="language"
          getComponent={() => LanguageScreen}
          options={{ title: LL.common.languagePreference() }}
        />
        <RootNavigator.Screen
          name="currency"
          getComponent={() => DisplayCurrencyScreen}
          options={{ title: LL.common.currency() }}
        />
        <RootNavigator.Screen
          name="security"
          getComponent={() => SecurityScreen}
          options={{ title: LL.common.security() }}
        />
        <RootNavigator.Screen
          name="developerScreen"
          getComponent={() => DeveloperScreen}
        />
        <RootNavigator.Screen
          name="sectionCompleted"
          getComponent={() => SectionCompleted}
          options={{
            headerShown: false,
            animation: "slide_from_bottom",
          }}
        />
        <RootNavigator.Screen
          name="phoneFlow"
          component={PhoneLoginNavigator}
          options={{
            title: LL.PhoneLoginInitiateScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="phoneRegistrationInitiate"
          options={{
            title: LL.common.phoneNumber(),
          }}
          getComponent={() => PhoneRegistrationInitiateScreen}
        />
        <RootNavigator.Screen
          name="phoneRegistrationValidate"
          getComponent={() => PhoneRegistrationValidateScreen}
          options={{
            title: LL.common.codeConfirmation(),
          }}
        />
        <RootNavigator.Screen
          name="transactionDetail"
          getComponent={() => TransactionDetailScreen}
          options={risingBelowStatusBar(stackAppearance.contentStyle.backgroundColor)}
        />
        <RootNavigator.Screen
          name="breezTransactionDetail"
          getComponent={() => BreezTransactionDetailScreen}
          options={risingBelowStatusBar(stackAppearance.contentStyle.backgroundColor)}
        />

        <RootNavigator.Screen
          name="priceHistory"
          getComponent={() => PriceHistoryScreen}
          options={{
            animation: "slide_from_right",
            title: LL.common.bitcoinPrice(),
          }}
        />
        {/* A store build has no Ask Flash route (assistantInThisBuild); where
          there is one, its gate closes it while assistantEnabled is off. */}
        {assistantInThisBuild() && (
          <RootNavigator.Screen
            name="askFlash"
            getComponent={() => AskFlashGate}
            options={{
              animation: "slide_from_right",
              title: LL.AskFlash.title(),
            }}
          />
        )}
        <RootNavigator.Screen
          name="accountScreen"
          getComponent={() => AccountScreen}
          options={{
            title: LL.common.account(),
          }}
        />
        <RootNavigator.Screen
          name="notificationSettingsScreen"
          getComponent={() => NotificationSettingsScreen}
          options={{
            title: LL.NotificationSettingsScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="transactionLimitsScreen"
          getComponent={() => TransactionLimitsScreen}
          options={{
            title: LL.common.transactionLimits(),
          }}
        />
        <RootNavigator.Screen
          name="emailRegistrationInitiate"
          getComponent={() => EmailRegistrationInitiateScreen}
          options={{
            title: LL.EmailRegistrationInitiateScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="emailRegistrationValidate"
          getComponent={() => EmailRegistrationValidateScreen}
          options={{
            title: LL.common.codeConfirmation(),
          }}
        />
        <RootNavigator.Screen
          name="emailLoginInitiate"
          getComponent={() => EmailLoginInitiateScreen}
          options={{
            title: LL.EmailLoginInitiateScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="emailLoginValidate"
          getComponent={() => EmailLoginValidateScreen}
          options={{
            title: LL.common.codeConfirmation(),
          }}
        />
        <RootNavigator.Screen
          name="totpRegistrationInitiate"
          getComponent={() => TotpRegistrationInitiateScreen}
          options={{
            title: LL.TotpRegistrationInitiateScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="totpRegistrationValidate"
          getComponent={() => TotpRegistrationValidateScreen}
          options={{
            title: LL.TotpRegistrationValidateScreen.title(),
          }}
        />
        <RootNavigator.Screen
          name="totpLoginValidate"
          getComponent={() => TotpLoginValidateScreen}
          options={{
            title: LL.TotpLoginValidateScreen.title(),
          }}
        />
        <RootNavigator.Group
          screenOptions={{
            title: "",
            headerShadowVisible: false,
          }}
        >
          <RootNavigator.Screen name="BackupOptions" getComponent={() => BackupOptions} />
          <RootNavigator.Screen
            name="BackupSeedPhrase"
            getComponent={() => BackupSeedPhrase}
          />
          <RootNavigator.Screen name="BackupVerify" getComponent={() => BackupVerify} />
          <RootNavigator.Screen
            name="BackupShowSeedPhrase"
            getComponent={() => BackupShowSeedPhrase}
          />
          <RootNavigator.Screen name="ImportWallet" getComponent={() => ImportWallet} />
          <RootNavigator.Screen
            name="ImportWalletOptions"
            getComponent={() => ImportWalletOptions}
          />
        </RootNavigator.Group>
        <RootNavigator.Screen
          name="TransactionHistoryTabs"
          getComponent={() => TransactionHistoryTabs}
          options={{ title: LL.TransactionScreen.transactionHistoryTitle() }}
        />
        <RootNavigator.Screen
          name="makeNostrPost"
          getComponent={makeNostrPost}
          options={{ title: LL.Social.postTitle() }}
        />
        <RootNavigator.Screen
          name="irisBrowser"
          getComponent={irisBrowser}
          options={{ title: LL.Social.socialFeedTitle(), headerShown: false }}
        />
        <RootNavigator.Screen
          name="USDTransactionHistory"
          getComponent={() => USDTransactionHistory}
          options={{ title: LL.TransactionScreen.transactionHistoryTitle() }}
        />
        <RootNavigator.Screen
          name="UnclaimedDepositsList"
          getComponent={() => UnclaimedDepositsList}
          options={{ title: LL.RefundFlow.refundListTitle() }}
        />
        <RootNavigator.Screen
          name="UnclaimedDepositDetails"
          getComponent={() => UnclaimedDepositDetails}
          options={{ title: "Deposit Details" }}
        />
        <RootNavigator.Screen
          name="RefundDeposit"
          getComponent={() => RefundDeposit}
          options={{ title: "Refund Deposit" }}
        />
        <RootNavigator.Screen
          name="Card"
          getComponent={() => CardScreen}
          options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
        />
        <RootNavigator.Screen
          name="VisaCard"
          getComponent={() => VisaCardScreen}
          options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
        />
        <RootNavigator.Screen
          name="VisaCardHistory"
          getComponent={() => VisaCardHistoryScreen}
          options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
        />
        <RootNavigator.Screen
          name="VisaCardGallery"
          getComponent={() => VisaCardGalleryScreen}
          options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
        />
        <RootNavigator.Screen
          name="MoreIslandsGallery"
          getComponent={() => MoreIslandsGalleryScreen}
          options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
        />
        <RootNavigator.Screen
          name="FedimintCard"
          getComponent={() => FedimintCardScreen}
          options={{
            title: "Fedimint Card",
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <RootNavigator.Screen
          name="FlashcardV2"
          getComponent={() => FlashcardV2Screen}
          options={{
            title: LL.FlashcardV2.title(),
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <RootNavigator.Screen
          name="CardOrder"
          getComponent={() => CardOrderRoute}
          options={{
            title: LL.FlashcardV2.title(),
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <RootNavigator.Screen
          name="CardOrders"
          getComponent={() => CardOrdersRoute}
          options={{
            title: LL.CardOrderScreen.myOrders(),
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <RootNavigator.Screen
          name="FlashcardV2Pin"
          getComponent={() => FlashcardV2PinScreen}
          options={({ route }) => ({
            title: {
              set: LL.FlashcardV2.setPinTitle(),
              change: LL.FlashcardV2.changePinTitle(),
            }[route.params.mode],
            headerStyle: { backgroundColor: colors.background },
          })}
        />
        <RootNavigator.Screen
          name="FlashcardV2Setup"
          getComponent={() => FlashcardV2SetupScreen}
          options={{
            title: LL.FlashcardV2.setUpTitle(),
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <RootNavigator.Screen
          name="FlashcardV2Reset"
          getComponent={() => FlashcardV2ResetScreen}
          options={{
            title: LL.FlashcardV2.pinOnlyReset(),
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <RootNavigator.Screen
          name="FlashcardV2Limits"
          getComponent={() => FlashcardV2LimitsScreen}
          options={{
            title: LL.FlashcardV2.limitsTitle(),
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <RootNavigator.Screen
          name="FlashcardV2TopUp"
          getComponent={() => FlashcardV2TopUpScreen}
          options={{
            title: LL.FlashcardV2.topUpTitle(),
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <RootNavigator.Screen
          name="CashoutDetails"
          getComponent={() => CashoutDetails}
          options={{ title: LL.Cashout.title() }}
        />
        <RootNavigator.Screen
          name="CashoutConfirmation"
          getComponent={() => CashoutConfirmation}
          options={{ title: LL.Cashout.reviewTitle() }}
        />
        <RootNavigator.Screen
          name="CashoutSuccess"
          getComponent={() => CashoutSuccess}
          options={{ headerShown: false }}
        />
        <RootNavigator.Screen
          name="EditNostrProfile"
          getComponent={editNostrProfileScreen}
          options={{ headerShown: true, title: LL.Nostr.editProfile() }}
        />
        <RootNavigator.Screen
          name="SignInViaQRCode"
          getComponent={() => SignInViaQRCode}
          options={{
            headerStyle: { backgroundColor: "#000" },
            animation: "slide_from_right",
          }}
        />
        <RootNavigator.Screen
          name="Nip29GroupChat"
          getComponent={() => SupportGroupChatScreen}
          options={{ headerShown: false }}
        />
        <RootNavigator.Screen
          name="AccountType"
          getComponent={() => AccountType}
          // The capabilities hub carries its own header block ("Do more with
          // Flash"); the nav bar stays untitled.
          options={{ title: "" }}
        />
        <RootNavigator.Screen
          name="PersonalInformation"
          getComponent={() => PersonalInformation}
          options={{ title: LL.AccountUpgrade.personalInfo() }}
        />
        <RootNavigator.Screen
          name="BusinessInformation"
          getComponent={() => BusinessInformation}
          options={{ title: LL.AccountUpgrade.businessInfo() }}
        />
        <RootNavigator.Screen
          name="BankInformation"
          getComponent={() => BankInformation}
          options={{ title: LL.AccountUpgrade.bankingInfo() }}
        />
        <RootNavigator.Screen
          name="Validation"
          getComponent={() => Validation}
          options={{ title: LL.AccountUpgrade.validation() }}
        />
        <RootNavigator.Screen
          name="IdentityDocumentType"
          getComponent={() => IdentityDocumentType}
          options={{ title: LL.AccountUpgrade.identityInfo() }}
        />
        <RootNavigator.Screen
          name="IdentityCapture"
          getComponent={() => IdentityCapture}
          options={{ headerShown: false }}
        />
        <RootNavigator.Screen
          name="IdentityReview"
          getComponent={() => IdentityReview}
          options={{ title: LL.AccountUpgrade.identityInfo() }}
        />
        <RootNavigator.Screen
          name="AccountUpgradeSuccess"
          getComponent={() => Success}
          options={{ headerShown: false }}
        />
        {/* Featured profile WebView entry */}
        <RootNavigator.Screen
          name="FeaturedProfileView"
          getComponent={() => FeaturedProfileView}
          options={{
            headerShown: false,
            animation: "fade_from_bottom",
            gestureEnabled: false,
          }}
        />
        <RootNavigator.Group
          screenOptions={{
            title: "",
            headerShadowVisible: false,
          }}
        >
          <RootNavigator.Screen name="TopupCashout" getComponent={() => TopupCashout} />
          <RootNavigator.Screen
            name="BridgeKycWebView"
            getComponent={() => BridgeKycWebView}
            options={risingBelowStatusBar(BRIDGE_PAGE_FIELD)}
          />
          <RootNavigator.Screen
            name="BridgeExternalAccountWebView"
            getComponent={() => BridgeExternalAccountWebView}
            options={risingBelowStatusBar(BRIDGE_PAGE_FIELD)}
          />
          <RootNavigator.Screen
            name="BridgeAddExternalAccount"
            getComponent={() => BridgeAddExternalAccount}
            options={{
              headerShown: false,
              animation: "slide_from_bottom",
            }}
          />
          <RootNavigator.Screen name="TopupDetails" getComponent={() => TopupDetails} />
          <RootNavigator.Screen name="BankTransfer" getComponent={() => BankTransfer} />
          <RootNavigator.Screen name="CardPayment" getComponent={() => CardPayment} />
          <RootNavigator.Screen
            name="paymentSuccess"
            getComponent={() => PaymentSuccessScreen}
            options={{ headerShown: false }}
          />
          <RootNavigator.Screen
            name="InviteFriend"
            getComponent={() => InviteFriend}
            options={{ headerShown: true, title: "Invitation" }}
          />
          <RootNavigator.Screen
            name="InviteFriendSuccess"
            getComponent={() => InviteFriendSuccess}
            options={{ headerShown: false }}
          />
          <RootNavigator.Screen
            name="MyReferrals"
            getComponent={() => MyReferrals}
            options={{ headerShown: true, title: "My Referrals" }}
          />
        </RootNavigator.Group>
      </RootNavigator.Navigator>
    </ReturnGuard>
  )
}

const StackChats = createNativeStackNavigator<ChatStackParamList>()

export const ChatNavigator = () => {
  const { LL } = useI18nContext()
  const appearance = useStackAppearance()
  const { screenListeners, isReturning } = useReturnGuard()
  return (
    <ReturnGuard isReturning={isReturning}>
      <StackChats.Navigator screenOptions={appearance} screenListeners={screenListeners}>
        <StackChats.Screen
          name="chatList"
          getComponent={() => ChatList}
          options={{
            title: LL.ChatScreen.title(),
            headerShown: false,
          }}
        />
        <StackChats.Screen
          name="messages"
          getComponent={() => Messages}
          options={{ headerShown: false }}
        />
        <StackChats.Screen
          name="contactDetails"
          getComponent={contactDetailsScreen}
          options={{
            headerShown: true,
            title: LL.ChatScreen.profile(),
            headerBackTitleVisible: false,
          }}
        />
      </StackChats.Navigator>
    </ReturnGuard>
  )
}

const StackContacts = createNativeStackNavigator<ContactStackParamList>()

export const ContactNavigator = () => {
  const { LL } = useI18nContext()
  const appearance = useStackAppearance()
  const { screenListeners, isReturning } = useReturnGuard()
  return (
    <ReturnGuard isReturning={isReturning}>
      <StackContacts.Navigator
        screenOptions={appearance}
        screenListeners={screenListeners}
      >
        <StackContacts.Screen
          name="contactList"
          getComponent={() => ContactsScreen}
          options={{
            title: LL.ContactsScreen.title(),
            headerShown: false,
          }}
        />
        <StackContacts.Screen
          name="contactDetail"
          getComponent={() => ContactsDetailScreen}
          options={{ headerShown: false }}
        />
      </StackContacts.Navigator>
    </ReturnGuard>
  )
}
const StackPhoneValidation = createNativeStackNavigator<PhoneValidationStackParamList>()

export const PhoneLoginNavigator = () => {
  const { screenListeners, isReturning } = useReturnGuard()
  return (
    <ReturnGuard isReturning={isReturning}>
      <StackPhoneValidation.Navigator
        screenOptions={{ headerShown: false }}
        screenListeners={screenListeners}
      >
        <StackPhoneValidation.Screen
          name="phoneLoginInitiate"
          getComponent={() => PhoneLoginInitiateScreen}
        />
        <StackPhoneValidation.Screen
          name="phoneLoginValidate"
          getComponent={() => PhoneLoginValidationScreen}
        />
      </StackPhoneValidation.Navigator>
    </ReturnGuard>
  )
}

const Tab = createBottomTabNavigator<PrimaryStackParamList>()

// The screens most often opened from Home. Naming one reads its file, so its
// first opening is as quick as the next ones.
const commonScreens = [
  sendBitcoinDestinationScreen,
  sendBitcoinDetailsScreen,
  receiveScreen,
  () => ScanningQRCodeScreen,
  () => TransactionDetailScreen,
  () => TransactionHistoryTabs,
  () => SettingsScreen,
]
const COMMON_SCREENS_DELAY_MS = 2000
const COMMON_SCREENS_GAP_MS = 100

// One at a time, once Home has settled, so a tap never waits for all of them.
const useReadCommonScreens = () => {
  React.useEffect(() => {
    let next = 0
    let timer = setTimeout(function read() {
      commonScreens[next]()
      next += 1
      if (next < commonScreens.length) timer = setTimeout(read, COMMON_SCREENS_GAP_MS)
    }, COMMON_SCREENS_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])
}

export const PrimaryNavigator = () => {
  useReadCommonScreens()
  // Here because this mounts once the start-up lock is passed, for everyone: a
  // map refresh that is due must not hold up the PIN screen.
  React.useEffect(startDirectoryRefresh, [])
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { persistentState } = usePersistentStateContext()

  return (
    <Tab.Navigator
      initialRouteName="Home"
      // The style guide's floating tab bar: symbols only (docs/style-guide.md).
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        tabBarActiveTintColor: colors.tabActive,
        tabBarInactiveTintColor: colors.tabInactive,
        tabBarStyle: styles.bottomNavigatorStyle,
        tabBarLabelStyle: { paddingBottom: 6, fontSize: 12, fontWeight: "bold" },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          // Home draws its own top row: profile, the logo, hide balance.
          headerShown: false,
          title: LL.HomeScreen.title(),
          tabBarAccessibilityLabel: LL.HomeScreen.title(),
          tabBarTestID: LL.HomeScreen.title(),
          tabBarIcon: ({ focused }) => <TabSymbol name="home" focused={focused} />,
        }}
      />
      {/* <Tab.Screen
        name="Contacts"
        component={ContactNavigator}
        options={{
          headerShown: false,
          title: LL.ContactsScreen.title(),
          tabBarAccessibilityLabel: LL.ContactsScreen.title(),
          tabBarTestID: LL.ContactsScreen.title(),
          tabBarIcon: ({ color }) => (
            <ContactsIcon {...testProps("Contacts")} color={color} />
          ),
        }}
      /> */}
      {persistentState.chatEnabled ? (
        <Tab.Screen
          name="Chat"
          component={ChatNavigator}
          options={({ route }) => ({
            headerShown: false,
            title: LL.ChatScreen.title(),
            tabBarStyle:
              getFocusedRouteNameFromRoute(route) === "messages"
                ? { display: "none" }
                : styles.bottomNavigatorStyle,
            tabBarIcon: ({ focused }) => (
              <View>
                <TabSymbol name="chat" focused={focused} />
                <NotificationBadge />
              </View>
            ),
          })}
        />
      ) : null}
      <Tab.Screen
        name="Map"
        getComponent={() => MapScreen}
        options={{
          title: LL.MapScreen.title(),
          headerShown: false,
          tabBarAccessibilityLabel: LL.MapScreen.title(),
          tabBarTestID: LL.MapScreen.title(),
          tabBarIcon: ({ focused }) => <TabSymbol name="map" focused={focused} />,
        }}
      />
      <Tab.Screen
        name="Scan"
        getComponent={() => ScanningQRCodeScreen}
        options={{
          title: LL.ScanningQRCodeScreen.title(),
          headerShown: true,
          headerShadowVisible: false,
          headerStyle: { backgroundColor: "#000" },
          tabBarAccessibilityLabel: LL.ScanningQRCodeScreen.title(),
          tabBarTestID: LL.ScanningQRCodeScreen.title(),
          tabBarIcon: ({ focused }) => <TabSymbol name="scan" focused={focused} />,
          tabBarStyle: { display: "none" },
        }}
      />
      {/* <Tab.Screen
        name="Earn"
        getComponent={() => EarnMapScreen}
        options={{
          title: LL.EarnScreen.title(),
          headerShown: false,
          tabBarAccessibilityLabel: LL.EarnScreen.title(),
          tabBarTestID: LL.EarnScreen.title(),
          tabBarIcon: ({ color }) => <LearnIcon {...testProps("Earn")} color={color} />,
        }}
      /> */}
    </Tab.Navigator>
  )
}
