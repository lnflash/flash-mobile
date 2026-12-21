import React, { useEffect, useMemo, useState } from "react"
import { Alert, Linking, TouchableOpacity, View } from "react-native"
import { Icon, Text, makeStyles } from "@rneui/themed"
import { StackNavigationProp } from "@react-navigation/stack"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { useCameraDevice, useCameraPermission } from "react-native-vision-camera"
import { useNavigation } from "@react-navigation/native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// utils
import { LNURL_DOMAINS } from "@app/config"
import { parseDestination } from "./payment-destination"
import { maybeResolveManualUsernameToLnurl } from "./payment-destination/resolve-username-to-lnurl"
import { logParseDestinationResult } from "@app/utils/analytics"

// types
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { DestinationDirection } from "./payment-destination/index.types"

// hooks
import {
  useAccountDefaultWalletLazyQuery,
  useRealtimePriceQuery,
  useScanningQrCodeScreenQuery,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useAppConfig } from "@app/hooks"
import { useCashInvoiceAmount } from "@app/hooks/use-cash-invoice-amount"

// components
import { Screen } from "../../components/screen"
import { statusBarTintFor } from "@app/utils/status-bar-tint"
import { PrimaryBtn } from "@app/components/buttons"
import { ActionBtns, QRCamera } from "@app/components/scan"

/**
 * The full-bleed camera field. `statusBarTintFor` derives the icon tint from it
 * (ENG-609) so the two can never drift apart.
 */
const CAMERA_FIELD = "#000"

export const ScanningQRCodeScreen = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const device = useCameraDevice("back", {
    physicalDevices: ["ultra-wide-angle-camera", "wide-angle-camera", "telephoto-camera"],
  })

  const { LL } = useI18nContext()
  const { hasPermission, requestPermission } = useCameraPermission()
  const {
    appConfig: {
      galoyInstance: { lnAddressHostname },
    },
  } = useAppConfig()

  const [pending, setPending] = useState(false)
  const cashInvoiceAmount = useCashInvoiceAmount()

  useRealtimePriceQuery({
    fetchPolicy: "network-only",
  })
  const [accountDefaultWalletQuery] = useAccountDefaultWalletLazyQuery({
    fetchPolicy: "no-cache",
  })
  const { data } = useScanningQrCodeScreenQuery({ skip: !useIsAuthed() })
  const wallets = data?.me?.defaultAccount.wallets
  const bitcoinNetwork = data?.globals?.network

  useEffect(() => {
    if (!hasPermission) {
      requestPermission()
    }
  }, [hasPermission, requestPermission])

  // The route hides its header, so the close button is drawn on the camera
  // itself. Opened from the home-screen widget the scanner can be the only
  // screen in the stack: close then lands on Home instead of doing nothing.
  const { top } = useSafeAreaInsets()
  const close = () => {
    if (navigation.canGoBack()) {
      navigation.goBack()
    } else {
      navigation.reset({ index: 0, routes: [{ name: "Primary" }] })
    }
  }
  const closeButton = (
    <TouchableOpacity
      style={[styles.close, { top: top + sg.space.md }]}
      onPress={close}
      accessibilityRole="button"
      accessibilityLabel={LL.common.close()}
      hitSlop={sg.space.md}
      testID="scanner-close"
    >
      <Icon name={"close"} size={28} color={"#fff"} type="ionicon" />
    </TouchableOpacity>
  )

  const processInvoice = useMemo(() => {
    return async (data: string | undefined) => {
      if (pending || !wallets || !bitcoinNetwork || !data) {
        return
      }
      try {
        setPending(true)

        // A bare Flash username scanned via QR whose recipient defaults to a
        // BTC/Breez wallet must be re-routed through LNURL, otherwise a USD
        // send fails as an intraledger payment. Mirror the manual-entry path.
        const destination =
          (await maybeResolveManualUsernameToLnurl({
            rawInput: data,
            myWalletIds: wallets.map((wallet) => wallet.id),
            lnAddressHostname,
            accountDefaultWalletQuery,
          })) ??
          (await parseDestination({
            rawInput: data,
            myWalletIds: wallets.map((wallet) => wallet.id),
            bitcoinNetwork,
            lnurlDomains: LNURL_DOMAINS,
            accountDefaultWalletQuery,
          }))
        logParseDestinationResult(destination)

        if (destination.valid) {
          // What the Cash wallet will actually be charged, as IBEX quotes it.
          // Still pending while it is asked, so a second scan waits.
          const invoiceAmount =
            destination.destinationDirection === DestinationDirection.Send
              ? await cashInvoiceAmount(destination)
              : undefined
          setPending(false)
          // The person left the scanner while the quote was asked.
          if (!navigation.isFocused()) return
          if (destination.destinationDirection === DestinationDirection.Send) {
            navigation.navigate("sendBitcoinDetails", {
              paymentDestination: destination,
              ...(invoiceAmount ? { invoiceAmount } : {}),
            })
          } else {
            navigation.reset({
              routes: [
                {
                  name: "Primary",
                },
                {
                  name: "redeemBitcoinDetail",
                  params: {
                    receiveDestination: destination,
                  },
                },
              ],
            })
          }
        } else {
          Alert.alert(
            LL.ScanningQRCodeScreen.invalidTitle(),
            destination.invalidReason === "InvoiceExpired"
              ? LL.ScanningQRCodeScreen.expiredContent({
                  found: data.toString(),
                })
              : LL.ScanningQRCodeScreen.invalidContent({
                  found: data.toString(),
                }),
            [
              {
                text: LL.common.ok(),
                onPress: () => setPending(false),
              },
            ],
          )
        }
      } catch (err: unknown) {
        if (err instanceof Error) {
          getCrashlytics().recordError(err)
          Alert.alert(err.toString(), "", [
            {
              text: LL.common.ok(),
              onPress: () => setPending(false),
            },
          ])
        }
      }
    }
  }, [
    LL.ScanningQRCodeScreen,
    LL.common,
    navigation,
    pending,
    bitcoinNetwork,
    wallets,
    accountDefaultWalletQuery,
    lnAddressHostname,
    cashInvoiceAmount,
  ])

  if (!hasPermission) {
    const openSettings = () => {
      Linking.openSettings().catch(() => {
        Alert.alert(LL.ScanningQRCodeScreen.unableToOpenSettings())
      })
    }

    return (
      <Screen backgroundColor={sg.color.page}>
        <View style={styles.permissionMissing}>
          <Surface
            look={sg.list.surface}
            style={styles.panel}
            contentStyle={styles.panelContent}
          >
            <Text type="h1" style={styles.permissionMissingText}>
              {LL.ScanningQRCodeScreen.permissionCamera()}
            </Text>
          </Surface>
        </View>
        <PrimaryBtn
          label={LL.ScanningQRCodeScreen.openSettings()}
          onPress={openSettings}
          btnStyle={{ marginHorizontal: sg.space.page, marginBottom: sg.space.page }}
        />
        {closeButton}
      </Screen>
    )
  } else if (device === null || device === undefined) {
    return (
      <Screen backgroundColor={sg.color.page}>
        <View style={styles.permissionMissing}>
          <Surface
            look={sg.list.surface}
            style={styles.panel}
            contentStyle={styles.panelContent}
          >
            <Text type="h1" style={styles.permissionMissingText}>
              {LL.ScanningQRCodeScreen.noCamera()}
            </Text>
          </Surface>
        </View>
        {closeButton}
      </Screen>
    )
  }

  return (
    // The camera fills the window, status-bar strip included, so the icons are
    // tinted for that field rather than for the theme (ENG-609).
    <Screen
      unsafe
      backgroundColor={CAMERA_FIELD}
      statusBar={statusBarTintFor(CAMERA_FIELD)}
    >
      <QRCamera device={device} processInvoice={processInvoice} />
      <ActionBtns processInvoice={processInvoice} />
      {closeButton}
    </Screen>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  close: {
    position: "absolute",
    right: sg.space.page,
    width: sg.size.headerButton,
    height: sg.size.headerButton,
    borderRadius: sg.size.headerButton / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    zIndex: 2,
  },
  permissionMissing: {
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
    paddingHorizontal: sg.space.page,
  },
  panel: {
    alignSelf: "stretch",
  },
  panelContent: {
    paddingHorizontal: sg.space.xl,
    paddingVertical: sg.space.xxl,
    alignItems: "center",
  },
  permissionMissingText: {
    textAlign: "center",
    color: sg.color.text,
    fontFamily: sg.font.semibold,
  },
}))
