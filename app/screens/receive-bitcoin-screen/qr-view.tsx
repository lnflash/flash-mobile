import React, { useMemo } from "react"
import { makeStyles, Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import {
  StyleSheet,
  ActivityIndicator,
  useWindowDimensions,
  StyleProp,
  ViewStyle,
  Pressable,
  Animated,
  Easing,
} from "react-native"

// components
import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { SuccessIconAnimation } from "@app/components/success-animation"
import { GaloyTertiaryButton } from "@app/components/atomic/galoy-tertiary-button"

// assets
import QRCode from "react-native-qrcode-svg"
import Logo from "@app/assets/logo/blink-logo-icon.png"

// types
import { InvoiceType, GetFullUriFn } from "./payment/index.types"

type Props = {
  type: InvoiceType
  getFullUri: GetFullUriFn | string | undefined
  loading: boolean
  completed: boolean
  err: string
  style?: StyleProp<ViewStyle>
  expired: boolean
  regenerateInvoiceFn?: () => void
  copyToClipboard?: () => void | undefined
  isPayCode: boolean
  canUsePayCode: boolean
  toggleIsSetLightningAddressModalVisible: () => void
}

export const QRView: React.FC<Props> = ({
  type,
  getFullUri,
  loading,
  completed,
  err,
  style,
  expired,
  regenerateInvoiceFn,
  copyToClipboard,
  isPayCode,
  canUsePayCode,
  toggleIsSetLightningAddressModalVisible,
}) => {
  const { LL } = useI18nContext()
  const { width, height } = useWindowDimensions()
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  const fieldSize = Math.max(1, Math.min(width, height) - 2 * sg.space.page)

  const scaleAnim = React.useRef(new Animated.Value(1)).current
  const isPayCodeAndCanUsePayCode = isPayCode && canUsePayCode
  const isReady = (!isPayCodeAndCanUsePayCode || Boolean(getFullUri)) && !loading && !err
  const displayingQR =
    !completed && isReady && !expired && (!isPayCode || isPayCodeAndCanUsePayCode)

  const breatheIn = () => {
    Animated.timing(scaleAnim, {
      toValue: 0.95,
      duration: 200,
      useNativeDriver: true,
      easing: Easing.inOut(Easing.quad),
    }).start()
  }

  const breatheOut = () => {
    if (!expired && copyToClipboard) copyToClipboard()
    Animated.timing(scaleAnim, {
      toValue: 1,
      duration: 100,
      useNativeDriver: true,
      easing: Easing.inOut(Easing.quad),
    }).start()
  }

  const renderSuccessView = useMemo(() => {
    if (completed) {
      return (
        <SuccessIconAnimation>
          <GaloyIcon name={"payment-success"} size={width / 2} />
        </SuccessIconAnimation>
      )
    }
    return null
  }, [completed, width])

  const renderQRCode = useMemo(() => {
    if (displayingQR && getFullUri) {
      let uri = ""
      if (typeof getFullUri === "string") {
        uri = getFullUri
      } else {
        uri = getFullUri({ uppercase: true })
      }
      return (
        <QRCode
          size={fieldSize}
          quietZone={Math.ceil(fieldSize * 0.12)}
          backgroundColor="white"
          color="black"
          value={uri}
          logoBackgroundColor="white"
          logo={Logo}
          logoSize={60}
          logoBorderRadius={10}
        />
      )
    }
    return null
  }, [displayingQR, getFullUri, fieldSize])

  const renderStatusView = useMemo(() => {
    if (!completed && !isReady) {
      return err !== "" ? (
        <Text type="p2" style={styles.error}>
          {err}
        </Text>
      ) : (
        <ActivityIndicator size="large" color={sg.color.accent} />
      )
    } else if (expired) {
      return (
        <>
          <Text type="p2" style={styles.marginBottom}>
            {LL.ReceiveScreen.invoiceHasExpired()}
          </Text>
          <GaloyTertiaryButton
            title={LL.ReceiveScreen.regenerateInvoiceButtonTitle()}
            onPress={regenerateInvoiceFn}
          />
        </>
      )
    } else if (isPayCode && !canUsePayCode) {
      return (
        <>
          <Text type="p2" style={styles.marginBottom}>
            {LL.ReceiveScreen.setUsernameToAcceptViaPaycode()}
          </Text>
          <GaloyTertiaryButton
            title={LL.ReceiveScreen.setUsernameButtonTitle()}
            onPress={toggleIsSetLightningAddressModalVisible}
          />
        </>
      )
    }
    return null
  }, [
    err,
    isReady,
    completed,
    styles,
    sg,
    expired,
    isPayCode,
    canUsePayCode,
    LL.ReceiveScreen,
    regenerateInvoiceFn,
    toggleIsSetLightningAddressModalVisible,
  ])

  return (
    <Pressable
      onPressIn={displayingQR ? breatheIn : () => {}}
      onPressOut={displayingQR ? breatheOut : () => {}}
    >
      <Animated.View
        style={[
          styles.container,
          { ...paymentLayout.selfCenter, maxWidth: fieldSize },
          displayingQR && styles.qrField,
          style,
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        {renderSuccessView}
        {renderQRCode}
        {renderStatusView}
      </Animated.View>
    </Pressable>
  )
}

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  container: {
    width: "100%",
    justifyContent: "center",
    alignItems: "center",
    aspectRatio: 1,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: sg.color.divider,
    marginBottom: sg.space.page,
    overflow: "hidden",
  },
  qrField: {
    backgroundColor: "white",
    borderWidth: 0,
  },
  error: {
    textAlign: "center",
    color: colors.error,
    paddingHorizontal: 40,
  },
  marginBottom: {
    marginBottom: sg.space.md,
    textAlign: "center",
    paddingHorizontal: sg.space.page,
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
  },
}))

export default React.memo(QRView)

const paymentLayout = StyleSheet.create({
  selfCenter: { alignSelf: "center" },
})
