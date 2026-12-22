import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useEffect } from "react"
import { ActivityIndicator, TouchableOpacity, View } from "react-native"
import { StackScreenProps } from "@react-navigation/stack"
import { makeStyles, useTheme, Text, Input } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import CountryPicker, {
  CountryCode,
  DARK_THEME,
  DEFAULT_THEME,
  Flag,
} from "react-native-country-picker-modal"
import {
  CountryCode as PhoneNumberCountryCode,
  getCountryCallingCode,
} from "libphonenumber-js/mobile"
import { useI18nContext } from "@app/i18n/i18n-react"

// components
import { ContactSupportButton } from "@app/components/contact-support-button/contact-support-button"
import { GaloyErrorBox } from "@app/components/atomic/galoy-error-box"
import { PrimaryBtn } from "@app/components/buttons"
import { Screen } from "../../components/screen"

// utils
import {
  ErrorType,
  RequestPhoneCodeStatus,
  useRequestPhoneCodeLogin,
} from "./request-phone-code-login"

// types
import { PhoneCodeChannelType } from "@app/graphql/generated"
import { PhoneValidationStackParamList } from "@app/navigation/stack-param-lists"

const DEFAULT_COUNTRY_CODE = "SV"
const PLACEHOLDER_PHONE_NUMBER = "123-456-7890"

type Props = StackScreenProps<PhoneValidationStackParamList, "phoneLoginInitiate">

export const PhoneLoginInitiateScreen: React.FC<Props> = ({ navigation }) => {
  const insets = useSafeAreaInsets()
  const { LL } = useI18nContext()
  const { colors, mode } = useTheme().theme
  const styles = useStyles()

  const {
    submitPhoneNumber,
    captchaLoading,
    status,
    setPhoneNumber,
    isSmsSupported,
    isReviewerPhone,
    isWhatsAppSupported,
    phoneInputInfo,
    phoneCodeChannel,
    error,
    validatedPhoneNumber,
    setStatus,
    setCountryCode,
    supportedCountries,
    loadingSupportedCountries,
  } = useRequestPhoneCodeLogin()

  useEffect(() => {
    if (status === RequestPhoneCodeStatus.SuccessRequestingCode) {
      setStatus(RequestPhoneCodeStatus.InputtingPhoneNumber)
      navigation.navigate("phoneLoginValidate", {
        phone: validatedPhoneNumber || "",
        channel: phoneCodeChannel,
      })
    }
  }, [status, phoneCodeChannel, validatedPhoneNumber, navigation, setStatus])

  let errorMessage: string | undefined
  if (error) {
    switch (error) {
      case ErrorType.FailedCaptchaError:
        errorMessage = LL.PhoneLoginInitiateScreen.errorRequestingCaptcha()
        break
      case ErrorType.RequestCodeError:
        errorMessage = LL.PhoneLoginInitiateScreen.errorRequestingCode()
        break
      case ErrorType.TooManyAttemptsError:
        errorMessage = LL.errors.tooManyRequestsPhoneCode()
        break
      case ErrorType.InvalidPhoneNumberError:
        errorMessage = LL.PhoneLoginInitiateScreen.errorInvalidPhoneNumber()
        break
      case ErrorType.UnsupportedCountryError:
        errorMessage = LL.PhoneLoginInitiateScreen.errorUnsupportedCountry()
        break
    }
  }
  if (
    !loadingSupportedCountries &&
    !isReviewerPhone &&
    !isSmsSupported &&
    !isWhatsAppSupported
  ) {
    errorMessage = LL.PhoneLoginInitiateScreen.errorUnsupportedCountry()
  }

  if (status === RequestPhoneCodeStatus.LoadingCountryCode) {
    return (
      <Screen style={styles.loadingView}>
        <ActivityIndicator size="large" color={colors.primary} />
      </Screen>
    )
  }

  return (
    <Screen
      preset="scroll"
      style={styles.screenStyle}
      keyboardOffset="navigationHeader"
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.viewWrapper}>
        <Text type={"p1"} style={styles.header}>
          {LL.PhoneLoginInitiateScreen.header()}
        </Text>
        <View style={styles.inputContainer}>
          <CountryPicker
            modalInsets={insets}
            theme={mode === "dark" ? DARK_THEME : DEFAULT_THEME}
            countryCode={
              (phoneInputInfo?.countryCode || DEFAULT_COUNTRY_CODE) as CountryCode
            }
            countryCodes={supportedCountries as CountryCode[]}
            onSelect={(country) => setCountryCode(country.cca2 as PhoneNumberCountryCode)}
            renderFlagButton={({ countryCode, onOpen }) => {
              return (
                countryCode && (
                  <TouchableOpacity
                    style={styles.countryPickerButtonStyle}
                    onPress={onOpen}
                  >
                    <Flag countryCode={countryCode} flagSize={24} />
                    <Text type="p1">
                      +{getCountryCallingCode(countryCode as PhoneNumberCountryCode)}
                    </Text>
                  </TouchableOpacity>
                )
              )
            }}
            withCallingCodeButton={true}
            withFilter={true}
            filterProps={{
              autoFocus: true,
            }}
            withCallingCode={true}
          />
          <Input
            testID="phone-login-number"
            placeholder={PLACEHOLDER_PHONE_NUMBER}
            containerStyle={styles.inputComponentContainerStyle}
            inputContainerStyle={styles.inputContainerStyle}
            renderErrorMessage={false}
            textContentType="telephoneNumber"
            keyboardType="phone-pad"
            value={phoneInputInfo?.rawPhoneNumber}
            onChangeText={setPhoneNumber}
            autoFocus={true}
          />
        </View>
        {errorMessage && (
          <>
            <GaloyErrorBox errorMessage={errorMessage} />
            <ContactSupportButton containerStyle={styles.contactSupportButton} />
          </>
        )}
      </View>
      {(isSmsSupported || isReviewerPhone) && (
        <PrimaryBtn
          label={
            isReviewerPhone
              ? LL.TopupDetails.continue()
              : LL.PhoneLoginInitiateScreen.sms()
          }
          loading={captchaLoading && phoneCodeChannel === PhoneCodeChannelType.Sms}
          onPress={() => submitPhoneNumber(PhoneCodeChannelType.Sms)}
          btnStyle={isWhatsAppSupported ? { marginBottom: 10 } : {}}
        />
      )}
      {isWhatsAppSupported && !isReviewerPhone && (
        <PrimaryBtn
          type={isSmsSupported ? "outline" : "solid"}
          label={LL.PhoneLoginInitiateScreen.whatsapp()}
          loading={captchaLoading && phoneCodeChannel === PhoneCodeChannelType.Whatsapp}
          onPress={() => submitPhoneNumber(PhoneCodeChannelType.Whatsapp)}
        />
      )}
    </Screen>
  )
}

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    screenStyle: {
      paddingHorizontal: g.space.page,
      padding: 20,
      flexGrow: 1,
    },
    inputContainer: {
      minHeight: 48,
      flexDirection: "row",
      marginBottom: 20,
    },
    header: {
      color: g.color.text,
      fontFamily: g.font.semibold,
      marginBottom: 20,
    },
    viewWrapper: {
      flex: 1,
    },
    countryPickerButtonStyle: {
      minHeight: g.size.headerButton,
      backgroundColor: g.nameCard.field.fill,
      minWidth: 110,
      borderColor: g.nameCard.field.idleBorder,
      borderWidth: g.nameCard.field.border,
      borderRadius: g.space.lg,
      paddingHorizontal: g.space.lg,
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
    },
    inputComponentContainerStyle: {
      flex: 1,
      marginLeft: 20,
      paddingLeft: 0,
      paddingRight: 0,
    },
    inputContainerStyle: {
      minHeight: g.size.headerButton,
      backgroundColor: g.nameCard.field.fill,
      flex: 1,
      borderWidth: g.nameCard.field.border,
      paddingHorizontal: g.space.lg,
      borderColor: g.nameCard.field.idleBorder,
      borderRadius: g.space.lg,
    },
    contactSupportButton: {
      marginTop: 10,
      backgroundColor: colors.button01,
    },
    loadingView: {
      flex: 1,
      justifyContent: "center",
      alignItems: "center",
    },
  }
})
