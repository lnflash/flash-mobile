import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useEffect, useRef, useState } from "react"
import { Modal, Platform, TouchableOpacity, View } from "react-native"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import {
  GooglePlaceData,
  GooglePlaceDetail,
  GooglePlacesAutocomplete,
  GooglePlacesAutocompleteRef,
} from "react-native-google-places-autocomplete"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useI18nContext } from "@app/i18n/i18n-react"

// components
import { PrimaryBtn } from "../buttons"

// env
import { GOOGLE_PLACE_API_KEY } from "@env"

type Props = {
  label: string
  placeholder: string
  value?: string
  errorMsg?: string
  isOptional?: boolean
  onAddressSelect: (data: GooglePlaceData, details: GooglePlaceDetail | null) => void
}

const AddressField: React.FC<Props> = ({
  label,
  placeholder,
  value,
  errorMsg,
  isOptional,
  onAddressSelect,
}) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { bottom, top } = useSafeAreaInsets()
  const { LL } = useI18nContext()

  const ref = useRef<GooglePlacesAutocompleteRef>(null)
  const [isFocused, setIsFocused] = useState(false)
  const [isVisible, setIsVisible] = useState(false)

  useEffect(() => {
    if (isVisible && ref.current) {
      ref.current.focus()
    }
  }, [isVisible, ref.current])

  return (
    <View style={styles.container}>
      <Text type="bl" bold>
        {label}
        {isOptional && (
          <Text type="caption" color={colors.grey2}>
            {LL.AccountUpgrade.optional()}
          </Text>
        )}
      </Text>
      <TouchableOpacity style={styles.input} onPress={() => setIsVisible(true)}>
        <Text type="bl" color={value ? colors.black : colors.placeholder}>
          {!!value ? value : placeholder}
        </Text>
      </TouchableOpacity>
      {!!errorMsg && (
        <Text type="caption" color={colors.red}>
          {errorMsg}
        </Text>
      )}
      <Modal
        animationType="slide"
        transparent={true}
        visible={isVisible}
        onRequestClose={() => setIsVisible(false)}
      >
        <View style={[styles.modal, { paddingTop: top, paddingBottom: bottom }]}>
          <GooglePlacesAutocomplete
            ref={ref}
            placeholder={placeholder}
            onFail={(err) => console.log("Google places auto complete", err)}
            onNotFound={() => console.log("Google places auto complete not found")}
            fetchDetails={true}
            debounce={300}
            onPress={(data, details) => {
              setIsVisible(false)
              onAddressSelect(data, details)
            }}
            query={{
              key: GOOGLE_PLACE_API_KEY,
              language: "en",
            }}
            styles={{
              textInput: [
                styles.googlePlace,
                isFocused ? { borderColor: colors.primary } : {},
              ],
              listView: {
                backgroundColor: colors.white,
              },
              row: {
                backgroundColor: colors.grey5,
              },
              separator: {
                backgroundColor: colors.black,
              },
              poweredContainer: {
                backgroundColor: colors.grey5,
              },
              description: {
                color: colors.black,
              },
            }}
            textInputProps={{
              onFocus: () => setIsFocused(true),
              onBlur: () => setIsFocused(false),
              autoFocus: true,
            }}
          />
          <PrimaryBtn label="Cancel" onPress={() => setIsVisible(false)} />
        </View>
      </Modal>
    </View>
  )
}

export default AddressField

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      marginBottom: g.space.xl,
    },
    input: {
      minHeight: g.size.headerButton,
      color: g.color.text,
      fontFamily: g.font.regular,
      paddingHorizontal: g.space.lg,
      paddingVertical: 20,
      marginTop: 5,
      marginBottom: 2,
      borderRadius: g.space.lg,
      borderWidth: g.nameCard.field.border,
      borderColor: g.nameCard.field.idleBorder,
      backgroundColor: g.nameCard.field.fill,
    },
    modal: {
      flex: 1,
      backgroundColor: colors.white,
      paddingHorizontal: 20,
    },
    googlePlace: {
      height: Platform.OS === "ios" ? 51 : 60,
      paddingHorizontal: 15,
      padding: 20,
      marginTop: 5,
      marginBottom: 15,
      borderWidth: 1,
      borderRadius: 10,
      borderColor: colors.grey4,
      backgroundColor: colors.grey5,
      fontSize: 16,
      fontFamily: "Inter-Regular",
      color: colors.black,
    },
  }
})
