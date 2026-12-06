import { enterDemo } from "@app/review-demo/session"
import React, { useEffect, useState } from "react"
import { Image, Pressable, StyleSheet, Text, View } from "react-native"
import LinearGradient from "react-native-linear-gradient"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "../../navigation/stack-param-lists"

// components
import { NEW_FLASHCARD_DESIGN } from "@app/utils/cashu-card-design"
import { FlashcardV2Art } from "@app/components/flashcard-v2-art"
import {
  BigAmount,
  BitcoinCoin,
  CashCoin,
  FlashLogo,
  HeroSurface,
  PillButton,
  SgIcon,
  Surface,
  TwoWaySwitch,
} from "@app/components/style-guide"
import { DeviceAccountFailModal } from "./device-account-fail-modal"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { useActivityIndicator, useAppConfig, useTapFlashcard } from "@app/hooks"
import { useCreateAccount } from "@app/hooks/useCreateAccount"
import { gradientPoints, useStyleGuide } from "@app/rne-theme/style-guide"

// utils
import { logGetStartedAction } from "@app/utils/analytics"

// assets
import Nfc from "@app/assets/icons/nfc.png"

type Props = StackScreenProps<RootStackParamList, "getStarted">

type WalletKey = "cash" | "bitcoin"

/** What the balance reads before there is an account: nothing in either wallet. */
const EMPTY_BALANCE: Record<WalletKey, string> = { cash: "$0.00", bitcoin: "₿0" }

/**
 * The first screen: the home screen's balance card, of which only the coin
 * switch works, above a tall frosted sheet that holds the Flash logo, Start,
 * Login and the card read. Three taps on the logo open the developer screen.
 */
export const GetStartedScreen: React.FC<Props> = ({ navigation }) => {
  const sg = useStyleGuide()
  const { firstOpen } = sg
  const insets = useSafeAreaInsets()
  const { LL } = useI18nContext()
  const { saveToken } = useAppConfig()
  const { toggleActivityIndicator } = useActivityIndicator()
  const { createDeviceAccountAndLogin, appcheckTokenLoading } = useCreateAccount()
  // The tap opens whichever card screen fits what was tapped (ENG-616).
  const tapFlashcard = useTapFlashcard()

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [secretMenuCounter, setSecretMenuCounter] = useState(0)
  const [wallet, setWallet] = useState<WalletKey>("cash")

  useEffect(() => {
    toggleActivityIndicator(loading || appcheckTokenLoading)
    return () => toggleActivityIndicator(false)
  }, [loading, appcheckTokenLoading])

  useEffect(() => {
    if (secretMenuCounter > 2) {
      setError(false)
      navigation.navigate("developerScreen")
      setSecretMenuCounter(0)
    }
  }, [navigation, secretMenuCounter])

  const handleCreateDeviceAccount = async () => {
    logGetStartedAction({
      action: "create_device_account",
      createDeviceAccountEnabled: Boolean(true),
    })
    setLoading(true)
    const token = await createDeviceAccountAndLogin()
    setLoading(false)
    if (token) {
      setError(false)
      saveToken(token)
      navigation.reset({
        index: 0,
        routes: [{ name: "authenticationCheck" }],
      })
    } else {
      navigation.navigate("phoneFlow")
    }
  }

  const onRestoreWallet = () => {
    setError(false)
    navigation.navigate("ImportWalletOptions")
  }

  const navigateToHomeScreen = () => {
    setError(false)
    navigation.replace("Primary")
  }

  const onPressLogo = () => setSecretMenuCounter(secretMenuCounter + 1)

  const onPressCard = () => tapFlashcard()

  const coinSize = (selected: boolean) =>
    selected ? sg.size.coinSelected : sg.size.coinIdle

  const options = [
    {
      key: "cash" as const,
      label: LL.HomeScreen.cash(),
      testID: "get-started-cash",
      renderIcon: (selected: boolean) => <CashCoin size={coinSize(selected)} />,
    },
    {
      key: "bitcoin" as const,
      label: LL.HomeScreen.bitcoin(),
      testID: "get-started-bitcoin",
      renderIcon: (selected: boolean) => <BitcoinCoin size={coinSize(selected)} />,
    },
  ]

  const headerButton = { width: sg.size.headerButton, height: sg.size.headerButton }
  // The sheet stacks its actions, so each keeps the full drawn height instead
  // of growing as it would in the home screen's horizontal action row.
  const stackedAction = { flex: 0, height: sg.size.actionHeight }

  return (
    <View
      style={[styles.page, { backgroundColor: sg.color.page, paddingTop: insets.top }]}
    >
      <View style={{ paddingHorizontal: sg.space.xl }} testID="get-started-backdrop">
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.header,
            {
              height: sg.size.headerHeight,
              paddingHorizontal: sg.space.xs,
              opacity: firstOpen.backdropOpacity,
            },
          ]}
          testID="get-started-backdrop-header"
        >
          <Surface
            look={sg.headerButton}
            style={headerButton}
            contentStyle={styles.center}
          >
            <SgIcon name="person" size={sg.size.icon.header} look={sg.headerIcon} />
          </Surface>
          <Surface
            look={sg.headerButton}
            style={headerButton}
            contentStyle={styles.center}
          >
            <SgIcon name="scan" size={sg.size.icon.header} look={sg.headerIcon} />
          </Surface>
        </View>
        <HeroSurface
          height={firstOpen.heroHeight}
          contentStyle={[styles.center, { gap: sg.space.xxl }]}
          testID="get-started-balance"
        >
          <View style={{ marginTop: sg.hero.switchLift }}>
            <TwoWaySwitch
              options={options}
              value={wallet}
              onChange={setWallet}
              accessibilityLabel={LL.HomeScreen.wallet()}
            />
          </View>
          <View pointerEvents="none" style={styles.stretch}>
            <BigAmount text={EMPTY_BALANCE[wallet]} testID="get-started-amount" />
          </View>
        </HeroSurface>
      </View>
      <Surface
        look={firstOpen.sheet}
        style={[
          styles.sheet,
          { marginTop: firstOpen.sheetGap, marginBottom: -firstOpen.sheet.radius },
        ]}
        contentStyle={{
          paddingHorizontal: sg.space.page,
          paddingBottom: insets.bottom + firstOpen.sheet.radius + sg.space.xl,
        }}
        testID="get-started-sheet"
      >
        <View
          style={[
            styles.handle,
            {
              marginTop: firstOpen.handle.top,
              width: firstOpen.handle.width,
              height: firstOpen.handle.height,
              borderRadius: firstOpen.handle.radius,
              backgroundColor: firstOpen.handle.color,
            },
          ]}
        />
        <View style={styles.logoArea}>
          {/* A plain testID: the e2e flows open the developer screen here. */}
          <Pressable onPress={onPressLogo} testID="get-started-logo">
            <FlashLogo width={firstOpen.logoWidth} />
          </Pressable>
        </View>
        <View style={{ gap: sg.space.lg }}>
          <PillButton
            variant="primary"
            label={LL.GetStartedScreen.quickStart()}
            icon="arrowRight"
            onPress={handleCreateDeviceAccount}
            style={stackedAction}
            testID="get-started-start"
          />
          <PillButton
            variant="secondary"
            label={LL.GetStartedScreen.restoreWallet()}
            icon="login"
            onPress={onRestoreWallet}
            style={stackedAction}
            testID="get-started-login"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try demo"
            testID="get-started-demo"
            onPress={() => enterDemo("phone")}
            style={styles.demoAction}
          >
            <Text style={[styles.demoActionText, { color: sg.color.text }]}>
              Try demo
            </Text>
          </Pressable>
          <LinearGradient
            colors={firstOpen.divider}
            {...gradientPoints(90)}
            style={[styles.divider, { marginHorizontal: sg.space.xl }]}
          />
          <Pressable
            onPress={onPressCard}
            accessibilityRole="button"
            accessibilityLabel={LL.CardScreen.readNfcCard()}
            testID="get-started-read-card"
            style={({ pressed }) => [pressed && { opacity: firstOpen.pressedOpacity }]}
          >
            <Surface
              look={firstOpen.cardRow}
              style={{ height: firstOpen.cardRowHeight }}
              contentStyle={[styles.row, { gap: sg.space.xxl }]}
            >
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <FlashcardV2Art
                  design={NEW_FLASHCARD_DESIGN}
                  width={firstOpen.cardPictureWidth}
                  accessibilityLabel={LL.FlashcardV2.title()}
                />
              </View>
              <Image
                source={Nfc}
                accessibilityElementsHidden
                style={{
                  width: firstOpen.nfcIcon,
                  height: firstOpen.nfcIcon,
                  tintColor: sg.color.accent,
                }}
              />
            </Surface>
          </Pressable>
        </View>
      </Surface>
      <DeviceAccountFailModal
        isVisible={error}
        closeModal={() => setError(false)}
        navigateToHomeScreen={navigateToHomeScreen}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  demoAction: { alignItems: "center", justifyContent: "center", minHeight: 44 },
  demoActionText: { fontFamily: "Inter-SemiBold", fontSize: 16 },
  page: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  stretch: {
    alignSelf: "stretch",
  },
  sheet: {
    flex: 1,
  },
  handle: {
    alignSelf: "center",
  },
  logoArea: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
})
