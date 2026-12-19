import { createBottomTabNavigator } from "@react-navigation/bottom-tabs"
import { CardStyleInterpolators, createStackNavigator } from "@react-navigation/stack"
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
import UsdtReceiveScreen from "@app/screens/usdt-receive/usdt-receive-screen"
import UsdtSendScreen from "@app/screens/usdt-send/usdt-send-screen"
import UsdtSendDetailScreen from "@app/screens/usdt-send/usdt-send-detail-screen"
import ReceiveScreen from "@app/screens/receive-bitcoin-screen/receive-screen"
import RedeemBitcoinDetailScreen from "@app/screens/redeem-lnurl-withdrawal-screen/redeem-bitcoin-detail-screen"
import RedeemBitcoinResultScreen from "@app/screens/redeem-lnurl-withdrawal-screen/redeem-bitcoin-result-screen"
import SendBitcoinConfirmationScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-confirmation-screen"
import SendBitcoinDestinationScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-destination-screen"
import SendBitcoinDetailsScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-details-screen"
import SendBitcoinSuccessScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-success-screen"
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
  BackupComplete,
  BackupDoubleCheck,
  BackupSeedPhrase,
  BackupShowSeedPhrase,
  BackupStart,
  BackupVerify,
  ImportWalletOptions,
  ImportWallet,
  BackupOptions,
  TransactionHistoryTabs,
  USDTransactionHistory,
  SignInViaQRCode,
  InviteFriend,
  InviteFriendSuccess,
  MyReferrals,
  VisaCardScreen,
  VisaCardGalleryScreen,
  MoreIslandsGalleryScreen,
  VisaCardHistoryScreen,
} from "@app/screens"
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
import NotificationBadge from "./notification-badge"
import EditNostrProfileScreen from "@app/screens/edit-nostr-profile/edit-nostr-profile"

import { NostrSettingsScreen } from "@app/screens/settings-screen/nostr-settings/nostr-settings-screen"
import ContactDetailsScreen from "@app/screens/chat/contactDetailsScreen"
import { SupportGroupChatScreen } from "@app/screens/chat/GroupChat/SupportGroupChat"
import Contacts from "@app/screens/chat/contacts"
import MakeNostrPost from "@app/screens/social/post"
import PostSuccess from "@app/screens/social/post-success"
import IrisBrowser from "@app/screens/social/iris-browser"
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
    cardStyle: page,
    headerStyle: page,
    headerTintColor: guide.color.text,
    headerTitleStyle: {
      color: guide.color.text,
      fontFamily: guide.font.semibold,
      fontWeight: "normal" as const,
    },
    headerBackTitleStyle: { color: guide.color.text, fontFamily: guide.font.medium },
    headerShadowVisible: false,
  }
}

const RootNavigator = createStackNavigator<RootStackParamList>()

export const RootStack = () => {
  const { persistentState } = usePersistentStateContext()
  const { LL } = useI18nContext()
  const { colors } = useTheme().theme
  const stackAppearance = useStackAppearance()
  const isAuthed = useIsAuthed()

  // Check if intro screen is displayed twice.
  const initialRouteName = isAuthed ? "authenticationCheck" : "getStarted"

  return (
    <RootNavigator.Navigator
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
        component={ReconciliationReport}
        options={{ headerShown: true, title: LL.reports.reconciliation() }}
      />
      <RootNavigator.Screen
        name="getStarted"
        component={GetStartedScreen}
        options={{ headerShown: false, animationEnabled: false }}
      />
      <RootNavigator.Screen
        name="UsernameSet"
        component={UsernameSet}
        options={{ headerShown: false, animationEnabled: false }}
      />
      <RootNavigator.Screen
        name="Welcome"
        component={Welcome}
        options={{ headerShown: false, animationEnabled: false }}
      />
      <RootNavigator.Screen
        name="authenticationCheck"
        component={AuthenticationCheckScreen}
        options={{ headerShown: false, animationEnabled: false }}
      />
      <RootNavigator.Screen
        name="authentication"
        component={AuthenticationScreen}
        options={{ headerShown: false, animationEnabled: false }}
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
          animationEnabled: false,
          title: LL.PrimaryScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="scanningQRCode"
        component={ScanningQRCodeScreen}
        options={{
          title: LL.ScanningQRCodeScreen.title(),
          headerShown: false,
          cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
        }}
      />
      <RootNavigator.Screen
        name="sendBitcoinDestination"
        component={SendBitcoinDestinationScreen}
        options={{
          title: persistentState.isAdvanceMode
            ? LL.SendBitcoinScreen.title()
            : LL.SendBitcoinScreen.send(),
        }}
      />
      <RootNavigator.Screen
        name="sendBitcoinDetails"
        component={SendBitcoinDetailsScreen}
        options={{
          title: persistentState.isAdvanceMode
            ? LL.SendBitcoinScreen.title()
            : LL.SendBitcoinScreen.send(),
        }}
      />
      <RootNavigator.Screen
        name="sendBitcoinConfirmation"
        component={SendBitcoinConfirmationScreen}
        options={{
          title: persistentState.isAdvanceMode
            ? LL.SendBitcoinScreen.title()
            : LL.SendBitcoinScreen.send(),
        }}
      />
      <RootNavigator.Screen
        name="sendBitcoinSuccess"
        component={SendBitcoinSuccessScreen}
        options={{
          headerShown: false,
        }}
      />
      <RootNavigator.Screen
        name="receiveUsdt"
        component={UsdtReceiveScreen}
        options={{ title: "Receive USDT" }}
      />
      <RootNavigator.Screen
        name="usdtSend"
        component={UsdtSendScreen}
        options={{ title: LL.UsdtSend.title() }}
      />
      <RootNavigator.Screen
        name="usdtSendDetail"
        component={UsdtSendDetailScreen}
        options={{ title: LL.UsdtSend.detailTitle() }}
      />
      <RootNavigator.Screen
        name="receiveBitcoin"
        component={ReceiveScreen}
        options={{
          title: LL.ReceiveScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="flashcardTopup"
        component={FlashcardTopup}
        options={{
          title: LL.ReceiveScreen.topupFlashcard(),
        }}
      />
      <RootNavigator.Screen
        name="redeemBitcoinDetail"
        component={RedeemBitcoinDetailScreen}
        options={{
          title: LL.RedeemBitcoinScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="redeemBitcoinResult"
        component={RedeemBitcoinResultScreen}
        options={{
          title: LL.RedeemBitcoinScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="conversionDetails"
        component={ConversionDetailsScreen}
        options={{
          title: LL.ConversionDetailsScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="conversionConfirmation"
        component={ConversionConfirmationScreen}
        options={{
          title: LL.ConversionConfirmationScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="conversionProgress"
        component={ConversionProgressScreen}
        options={{
          headerShown: false,
          // A swipe back would leave a payment in flight with no screen.
          gestureEnabled: false,
          title: LL.ConversionProgressScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="conversionSuccess"
        component={ConversionSuccessScreen}
        options={{
          headerShown: false,
          title: LL.ConversionSuccessScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="earnsSection"
        component={EarnSection}
        options={{
          cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
          headerStyle: { backgroundColor: colors?._gold },
          headerTintColor: colors._black,
          headerTitleStyle: {
            fontWeight: "bold",
            fontSize: 18,
          },
          headerBackTitleStyle: { color: colors._black },
        }}
      />
      <RootNavigator.Screen
        name="earnsQuiz"
        component={EarnQuiz}
        options={{
          headerShown: false,
          cardStyleInterpolator: CardStyleInterpolators.forVerticalIOS,
        }}
      />
      <RootNavigator.Screen
        name="settings"
        component={SettingsScreen}
        options={() => ({
          title: LL.SettingsScreen.title(),
        })}
      />
      <RootNavigator.Screen
        name="NostrSettingsScreen"
        component={NostrSettingsScreen}
        options={{
          title: LL.SettingsScreen.showNostrSecret() || "Chat Settings",
          headerBackTitleVisible: false,
        }}
      />
      <RootNavigator.Screen
        name="Contacts"
        component={Contacts}
        options={{ title: "Contacts" }}
      />
      <RootNavigator.Screen
        name="addressScreen"
        component={GaloyAddressScreen}
        options={() => ({
          title: "",
        })}
      />
      <RootNavigator.Screen
        name="BankAccounts"
        component={BankAccountsScreen}
        options={{ title: LL.BankAccountsScreen.title() }}
      />
      <RootNavigator.Screen
        name="EditBankAccount"
        component={EditBankAccountScreen}
        options={({ route }) => ({
          title:
            route.params.mode === "add"
              ? LL.BankAccountsScreen.addTitle()
              : LL.BankAccountsScreen.editTitle(),
        })}
      />
      <RootNavigator.Screen
        name="defaultWallet"
        component={DefaultWalletScreen}
        options={() => ({
          title: LL.DefaultWalletScreen.title(),
        })}
      />
      <RootNavigator.Screen
        name="theme"
        component={ThemeScreen}
        options={() => ({
          title: LL.ThemeScreen.title(),
        })}
      />
      <RootNavigator.Screen
        name="language"
        component={LanguageScreen}
        options={{ title: LL.common.languagePreference() }}
      />
      <RootNavigator.Screen
        name="currency"
        component={DisplayCurrencyScreen}
        options={{ title: LL.common.currency() }}
      />
      <RootNavigator.Screen
        name="security"
        component={SecurityScreen}
        options={{ title: LL.common.security() }}
      />
      <RootNavigator.Screen name="developerScreen" component={DeveloperScreen} />
      <RootNavigator.Screen
        name="sectionCompleted"
        component={SectionCompleted}
        options={{
          headerShown: false,
          cardStyleInterpolator: CardStyleInterpolators.forVerticalIOS,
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
        component={PhoneRegistrationInitiateScreen}
      />
      <RootNavigator.Screen
        name="phoneRegistrationValidate"
        component={PhoneRegistrationValidateScreen}
        options={{
          title: LL.common.codeConfirmation(),
        }}
      />
      <RootNavigator.Screen
        name="transactionDetail"
        component={TransactionDetailScreen}
        options={{
          headerShown: false,
          cardStyleInterpolator: CardStyleInterpolators.forModalPresentationIOS,
        }}
      />
      <RootNavigator.Screen
        name="breezTransactionDetail"
        component={BreezTransactionDetailScreen}
        options={{
          headerShown: false,
          cardStyleInterpolator: CardStyleInterpolators.forModalPresentationIOS,
        }}
      />

      <RootNavigator.Screen
        name="priceHistory"
        component={PriceHistoryScreen}
        options={{
          cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
          title: LL.common.bitcoinPrice(),
        }}
      />
      {/* A store build has no Ask Flash route (assistantInThisBuild); where
          there is one, its gate closes it while assistantEnabled is off. */}
      {assistantInThisBuild() && (
        <RootNavigator.Screen
          name="askFlash"
          component={AskFlashGate}
          options={{
            cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
            title: LL.AskFlash.title(),
          }}
        />
      )}
      <RootNavigator.Screen
        name="accountScreen"
        component={AccountScreen}
        options={{
          title: LL.common.account(),
        }}
      />
      <RootNavigator.Screen
        name="notificationSettingsScreen"
        component={NotificationSettingsScreen}
        options={{
          title: LL.NotificationSettingsScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="transactionLimitsScreen"
        component={TransactionLimitsScreen}
        options={{
          title: LL.common.transactionLimits(),
        }}
      />
      <RootNavigator.Screen
        name="emailRegistrationInitiate"
        component={EmailRegistrationInitiateScreen}
        options={{
          title: LL.EmailRegistrationInitiateScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="emailRegistrationValidate"
        component={EmailRegistrationValidateScreen}
        options={{
          title: LL.common.codeConfirmation(),
        }}
      />
      <RootNavigator.Screen
        name="emailLoginInitiate"
        component={EmailLoginInitiateScreen}
        options={{
          title: LL.EmailLoginInitiateScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="emailLoginValidate"
        component={EmailLoginValidateScreen}
        options={{
          title: LL.common.codeConfirmation(),
        }}
      />
      <RootNavigator.Screen
        name="totpRegistrationInitiate"
        component={TotpRegistrationInitiateScreen}
        options={{
          title: LL.TotpRegistrationInitiateScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="totpRegistrationValidate"
        component={TotpRegistrationValidateScreen}
        options={{
          title: LL.TotpRegistrationValidateScreen.title(),
        }}
      />
      <RootNavigator.Screen
        name="totpLoginValidate"
        component={TotpLoginValidateScreen}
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
        <RootNavigator.Screen name="BackupOptions" component={BackupOptions} />
        <RootNavigator.Screen name="BackupStart" component={BackupStart} />
        <RootNavigator.Screen name="BackupSeedPhrase" component={BackupSeedPhrase} />
        <RootNavigator.Screen name="BackupDoubleCheck" component={BackupDoubleCheck} />
        <RootNavigator.Screen name="BackupVerify" component={BackupVerify} />
        <RootNavigator.Screen
          name="BackupComplete"
          component={BackupComplete}
          options={{ headerShown: false }}
        />
        <RootNavigator.Screen
          name="BackupShowSeedPhrase"
          component={BackupShowSeedPhrase}
        />
        <RootNavigator.Screen name="ImportWallet" component={ImportWallet} />
        <RootNavigator.Screen
          name="ImportWalletOptions"
          component={ImportWalletOptions}
        />
      </RootNavigator.Group>
      <RootNavigator.Screen
        name="TransactionHistoryTabs"
        component={TransactionHistoryTabs}
        options={{ title: LL.TransactionScreen.transactionHistoryTitle() }}
      />
      <RootNavigator.Screen
        name="makeNostrPost"
        component={MakeNostrPost}
        options={{ title: LL.Social.postTitle() }}
      />
      <RootNavigator.Screen
        name="postSuccess"
        component={PostSuccess}
        options={{ title: LL.Social.postSuccessTitle(), headerShown: false }}
      />
      <RootNavigator.Screen
        name="irisBrowser"
        component={IrisBrowser}
        options={{ title: LL.Social.socialFeedTitle(), headerShown: false }}
      />
      <RootNavigator.Screen
        name="USDTransactionHistory"
        component={USDTransactionHistory}
        options={{ title: LL.TransactionScreen.transactionHistoryTitle() }}
      />
      <RootNavigator.Screen
        name="UnclaimedDepositsList"
        component={UnclaimedDepositsList}
        options={{ title: LL.RefundFlow.refundListTitle() }}
      />
      <RootNavigator.Screen
        name="UnclaimedDepositDetails"
        component={UnclaimedDepositDetails}
        options={{ title: "Deposit Details" }}
      />
      <RootNavigator.Screen
        name="RefundDeposit"
        component={RefundDeposit}
        options={{ title: "Refund Deposit" }}
      />
      <RootNavigator.Screen
        name="Card"
        component={CardScreen}
        options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
      />
      <RootNavigator.Screen
        name="VisaCard"
        component={VisaCardScreen}
        options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
      />
      <RootNavigator.Screen
        name="VisaCardHistory"
        component={VisaCardHistoryScreen}
        options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
      />
      <RootNavigator.Screen
        name="VisaCardGallery"
        component={VisaCardGalleryScreen}
        options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
      />
      <RootNavigator.Screen
        name="MoreIslandsGallery"
        component={MoreIslandsGalleryScreen}
        options={{ title: "", headerStyle: { backgroundColor: colors.background } }}
      />
      <RootNavigator.Screen
        name="FedimintCard"
        component={FedimintCardScreen}
        options={{
          title: "Fedimint Card",
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <RootNavigator.Screen
        name="FlashcardV2"
        component={FlashcardV2Screen}
        options={{
          title: LL.FlashcardV2.title(),
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <RootNavigator.Screen
        name="CardOrder"
        component={CardOrderRoute}
        options={{
          title: LL.FlashcardV2.title(),
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <RootNavigator.Screen
        name="CardOrders"
        component={CardOrdersRoute}
        options={{
          title: LL.CardOrderScreen.myOrders(),
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <RootNavigator.Screen
        name="FlashcardV2Pin"
        component={FlashcardV2PinScreen}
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
        component={FlashcardV2SetupScreen}
        options={{
          title: LL.FlashcardV2.setUpTitle(),
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <RootNavigator.Screen
        name="FlashcardV2Reset"
        component={FlashcardV2ResetScreen}
        options={{
          title: LL.FlashcardV2.pinOnlyReset(),
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <RootNavigator.Screen
        name="FlashcardV2Limits"
        component={FlashcardV2LimitsScreen}
        options={{
          title: LL.FlashcardV2.limitsTitle(),
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <RootNavigator.Screen
        name="FlashcardV2TopUp"
        component={FlashcardV2TopUpScreen}
        options={{
          title: LL.FlashcardV2.topUpTitle(),
          headerStyle: { backgroundColor: colors.background },
        }}
      />
      <RootNavigator.Screen
        name="CashoutDetails"
        component={CashoutDetails}
        options={{ title: LL.Cashout.title() }}
      />
      <RootNavigator.Screen
        name="CashoutConfirmation"
        component={CashoutConfirmation}
        options={{ title: LL.Cashout.reviewTitle() }}
      />
      <RootNavigator.Screen
        name="CashoutSuccess"
        component={CashoutSuccess}
        options={{ headerShown: false }}
      />
      <RootNavigator.Screen
        name="EditNostrProfile"
        component={EditNostrProfileScreen}
        options={{ headerShown: true, title: LL.Nostr.editProfile() }}
      />
      <RootNavigator.Screen
        name="SignInViaQRCode"
        component={SignInViaQRCode}
        options={{
          headerStyle: { backgroundColor: "#000" },
          cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
        }}
      />
      <RootNavigator.Screen
        name="Nip29GroupChat"
        component={SupportGroupChatScreen}
        options={{ headerShown: false }}
      />
      <RootNavigator.Screen
        name="AccountType"
        component={AccountType}
        // The capabilities hub carries its own header block ("Do more with
        // Flash"); the nav bar stays untitled.
        options={{ title: "" }}
      />
      <RootNavigator.Screen
        name="PersonalInformation"
        component={PersonalInformation}
        options={{ title: LL.AccountUpgrade.personalInfo() }}
      />
      <RootNavigator.Screen
        name="BusinessInformation"
        component={BusinessInformation}
        options={{ title: LL.AccountUpgrade.businessInfo() }}
      />
      <RootNavigator.Screen
        name="BankInformation"
        component={BankInformation}
        options={{ title: LL.AccountUpgrade.bankingInfo() }}
      />
      <RootNavigator.Screen
        name="Validation"
        component={Validation}
        options={{ title: LL.AccountUpgrade.validation() }}
      />
      <RootNavigator.Screen
        name="IdentityDocumentType"
        component={IdentityDocumentType}
        options={{ title: LL.AccountUpgrade.identityInfo() }}
      />
      <RootNavigator.Screen
        name="IdentityCapture"
        component={IdentityCapture}
        options={{ headerShown: false }}
      />
      <RootNavigator.Screen
        name="IdentityReview"
        component={IdentityReview}
        options={{ title: LL.AccountUpgrade.identityInfo() }}
      />
      <RootNavigator.Screen
        name="AccountUpgradeSuccess"
        component={Success}
        options={{ headerShown: false }}
      />
      {/* Featured profile WebView entry */}
      <RootNavigator.Screen
        name="FeaturedProfileView"
        component={FeaturedProfileView}
        options={{
          headerShown: false,
          cardStyleInterpolator: CardStyleInterpolators.forFadeFromBottomAndroid,
          gestureEnabled: false,
        }}
      />
      <RootNavigator.Group
        screenOptions={{
          title: "",
          headerShadowVisible: false,
        }}
      >
        <RootNavigator.Screen name="TopupCashout" component={TopupCashout} />
        <RootNavigator.Screen
          name="BridgeKycWebView"
          component={BridgeKycWebView}
          options={{
            headerShown: false,
            cardStyleInterpolator: CardStyleInterpolators.forModalPresentationIOS,
          }}
        />
        <RootNavigator.Screen
          name="BridgeExternalAccountWebView"
          component={BridgeExternalAccountWebView}
          options={{
            headerShown: false,
            cardStyleInterpolator: CardStyleInterpolators.forModalPresentationIOS,
          }}
        />
        <RootNavigator.Screen
          name="BridgeAddExternalAccount"
          component={BridgeAddExternalAccount}
          options={{
            headerShown: false,
            cardStyleInterpolator: CardStyleInterpolators.forModalPresentationIOS,
          }}
        />
        <RootNavigator.Screen name="TopupDetails" component={TopupDetails} />
        <RootNavigator.Screen name="BankTransfer" component={BankTransfer} />
        <RootNavigator.Screen name="CardPayment" component={CardPayment} />
        <RootNavigator.Screen
          name="paymentSuccess"
          component={PaymentSuccessScreen}
          options={{ headerShown: false }}
        />
        <RootNavigator.Screen
          name="InviteFriend"
          component={InviteFriend}
          options={{ headerShown: true, title: "Invitation" }}
        />
        <RootNavigator.Screen
          name="InviteFriendSuccess"
          component={InviteFriendSuccess}
          options={{ headerShown: false }}
        />
        <RootNavigator.Screen
          name="MyReferrals"
          component={MyReferrals}
          options={{ headerShown: true, title: "My Referrals" }}
        />
      </RootNavigator.Group>
    </RootNavigator.Navigator>
  )
}

const StackChats = createStackNavigator<ChatStackParamList>()

export const ChatNavigator = () => {
  const { LL } = useI18nContext()
  const appearance = useStackAppearance()
  return (
    <StackChats.Navigator screenOptions={appearance}>
      <StackChats.Screen
        name="chatList"
        component={ChatList}
        options={{
          title: LL.ChatScreen.title(),
          headerShown: false,
        }}
      />
      <StackChats.Screen
        name="messages"
        component={Messages}
        options={{ headerShown: false }}
      />
      <StackChats.Screen
        name="contactDetails"
        component={ContactDetailsScreen}
        options={{
          headerShown: true,
          title: "Contact Details",
          headerBackTitleVisible: false,
        }}
      />
    </StackChats.Navigator>
  )
}

const StackContacts = createStackNavigator<ContactStackParamList>()

export const ContactNavigator = () => {
  const { LL } = useI18nContext()
  const appearance = useStackAppearance()
  return (
    <StackContacts.Navigator screenOptions={appearance}>
      <StackContacts.Screen
        name="contactList"
        component={ContactsScreen}
        options={{
          title: LL.ContactsScreen.title(),
          headerShown: false,
        }}
      />
      <StackContacts.Screen
        name="contactDetail"
        component={ContactsDetailScreen}
        options={{ headerShown: false }}
      />
    </StackContacts.Navigator>
  )
}
const StackPhoneValidation = createStackNavigator<PhoneValidationStackParamList>()

export const PhoneLoginNavigator = () => (
  <StackPhoneValidation.Navigator screenOptions={{ headerShown: false }}>
    <StackPhoneValidation.Screen
      name="phoneLoginInitiate"
      component={PhoneLoginInitiateScreen}
    />
    <StackPhoneValidation.Screen
      name="phoneLoginValidate"
      component={PhoneLoginValidationScreen}
    />
  </StackPhoneValidation.Navigator>
)

const Tab = createBottomTabNavigator<PrimaryStackParamList>()

export const PrimaryNavigator = () => {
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
        component={MapScreen}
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
        component={ScanningQRCodeScreen}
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
        component={EarnMapScreen}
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
