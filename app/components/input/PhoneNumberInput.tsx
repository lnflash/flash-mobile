import React, { useMemo } from "react"
import { TouchableOpacity, View } from "react-native"
import { Input, makeStyles, Text, useTheme } from "@rneui/themed"
import {
  CountryCode as PhoneNumberCountryCode,
  getCountryCallingCode,
} from "libphonenumber-js/mobile"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import CountryPicker, {
  DARK_THEME,
  DEFAULT_THEME,
  Flag,
  CountryCode,
} from "react-native-country-picker-modal"
import { PhoneCodeChannelType, useSupportedCountriesQuery } from "@app/graphql/generated"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import { Surface } from "../style-guide/surface"

const DEFAULT_COUNTRY_CODE = "JM"
const PLACEHOLDER_PHONE_NUMBER = "876-555-7890"

type Props = {
  title: string
  countryCode?: CountryCode
  phoneNumber?: string
  setCountryCode: (countryCode: CountryCode) => void
  setPhoneNumber: (val: string) => void
}

const PhoneNumberInput: React.FC<Props> = ({
  title,
  countryCode,
  phoneNumber,
  setCountryCode,
  setPhoneNumber,
}) => {
  const insets = useSafeAreaInsets()
  const styles = useStyles()
  const sg = useStyleGuide()
  const { mode } = useTheme().theme

  const { data } = useSupportedCountriesQuery()
  const { supportedCountries } = useMemo(() => {
    const currentCountry = data?.globals?.supportedCountries.find(
      (country) => country.id === countryCode,
    )

    const supportedCountries = (data?.globals?.supportedCountries.map(
      (country) => country.id,
    ) || []) as CountryCode[]

    const isWhatsAppSupported =
      currentCountry?.supportedAuthChannels.includes(PhoneCodeChannelType.Whatsapp) ||
      false
    const isSmsSupported =
      currentCountry?.supportedAuthChannels.includes(PhoneCodeChannelType.Sms) || false

    return {
      isWhatsAppSupported,
      isSmsSupported,
      supportedCountries,
    }
  }, [data?.globals, countryCode])

  return (
    <View style={styles.wrapper}>
      {title ? (
        <Text type={"p1"} style={styles.header}>
          {title}
        </Text>
      ) : null}
      <Surface
        look={sg.list.surface}
        style={styles.inputSurface}
        contentStyle={styles.inputContainer}
      >
        <CountryPicker
          modalInsets={insets}
          theme={mode === "dark" ? DARK_THEME : DEFAULT_THEME}
          countryCode={countryCode || DEFAULT_COUNTRY_CODE}
          countryCodes={supportedCountries}
          onSelect={(country) => setCountryCode(country.cca2)}
          renderFlagButton={({ countryCode, onOpen }) =>
            countryCode && (
              <TouchableOpacity style={styles.countryPickerButtonStyle} onPress={onOpen}>
                <Flag countryCode={countryCode} flagSize={24} />
                <Text type="p1" style={styles.callingCode}>
                  +{getCountryCallingCode(countryCode as PhoneNumberCountryCode)}
                </Text>
              </TouchableOpacity>
            )
          }
          withCallingCodeButton={true}
          withFilter={true}
          withCallingCode={true}
          filterProps={{
            autoFocus: true,
          }}
        />
        <Input
          placeholder={PLACEHOLDER_PHONE_NUMBER}
          placeholderTextColor={sg.color.textMuted}
          containerStyle={styles.inputComponentContainerStyle}
          inputContainerStyle={styles.inputContainerStyle}
          inputStyle={styles.inputStyle}
          renderErrorMessage={false}
          textContentType="telephoneNumber"
          keyboardType="phone-pad"
          value={phoneNumber}
          onChangeText={setPhoneNumber}
          autoFocus={true}
        />
      </Surface>
    </View>
  )
}

export default PhoneNumberInput

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    wrapper: {
      marginBottom: sg.space.md,
    },
    header: {
      marginBottom: sg.space.tight,
      color: sg.color.textMuted,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
    },
    inputSurface: {
      marginBottom: sg.space.md,
    },
    inputContainer: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.rowHeight,
      paddingLeft: sg.space.sm,
      paddingRight: sg.space.xl,
    },
    countryPickerButtonStyle: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.md,
      gap: sg.space.tight,
    },
    callingCode: {
      color: sg.color.text,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
    },
    inputComponentContainerStyle: {
      flex: 1,
      flexShrink: 1,
      minWidth: 0,
      marginLeft: sg.space.sm,
      marginRight: 0,
      paddingLeft: 0,
      paddingRight: 0,
    },
    inputContainerStyle: {
      minHeight: sg.size.rowHeight,
      borderWidth: 0,
      borderBottomWidth: 0,
      backgroundColor: "transparent",
      paddingHorizontal: 0,
    },
    inputStyle: {
      minHeight: sg.size.rowHeight,
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.button.size,
      paddingHorizontal: 0,
      paddingVertical: 0,
      textAlignVertical: "center" as const,
    },
  }
})
