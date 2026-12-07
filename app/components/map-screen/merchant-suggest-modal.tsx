import React from "react"
import {
  ScrollView,
  View,
  TouchableWithoutFeedback,
  Keyboard,
  Linking,
} from "react-native"
import Modal from "react-native-modal"
import { useI18nContext } from "@app/i18n/i18n-react"
import { makeStyles, Text, Input, Image } from "@rneui/themed"

import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { Surface } from "@app/components/style-guide/surface"

// assets
import PinImage from "../../assets/images/pin-image-ln.png"

// components
import { GaloyPrimaryButton } from "../atomic/galoy-primary-button"
import { GaloySecondaryButton } from "../atomic/galoy-secondary-button"

type Props = {
  isVisible: boolean
  setIsVisible: (isVisible: boolean) => void
  businessName: string
  setBusinessName: (title: string) => void
  onSubmit: () => void
  selectedLocation?: { latitude: number; longitude: number }
}

/**
 * The merchant suggestion sheet: an illustration, the selected point, a name
 * field and the request and cancel actions, on the guide's sheet surface.
 */
export const MerchantSuggestModal: React.FC<Props> = ({
  isVisible,
  setIsVisible,
  businessName,
  setBusinessName,
  onSubmit,
  selectedLocation,
}) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles()

  const closeModal = () => {
    setIsVisible(false)
  }

  // Function to open the location in Google Maps
  const openInGoogleMaps = () => {
    if (selectedLocation) {
      const url = `https://www.google.com/maps/search/?api=1&query=${selectedLocation.latitude},${selectedLocation.longitude}`
      Linking.openURL(url)
    }
  }

  return (
    <Modal
      isVisible={isVisible}
      backdropOpacity={0.3}
      backdropColor={sg.color.text}
      onBackdropPress={closeModal}
      style={styles.topScreen}
    >
      <Surface
        look={sg.sheet.surface}
        style={styles.modalCard}
        contentStyle={{ paddingVertical: sg.space.xxl }}
      >
        <ScrollView style={styles.scrollViewStyle} keyboardShouldPersistTaps="handled">
          <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
            <View>
              <Image
                source={PinImage}
                style={styles.stableSatsImage}
                resizeMode="contain"
              />
              <Text style={styles.cardTitle}>{LL.MerchantSuggestModal.header()}</Text>

              <Text style={styles.cardDescription}>
                {LL.MerchantSuggestModal.body()}{" "}
              </Text>

              {/* Display the selected coordinates */}
              {selectedLocation && (
                <View style={styles.marginBottom}>
                  <Text style={[styles.cardDescription, styles.coordinates]}>
                    {LL.MapScreen.selectedCoordinates()}
                    {"Latitude: "}
                    {selectedLocation.latitude.toPrecision(5)}
                    {"\n"}
                    {"Longitude: "}
                    {selectedLocation.longitude.toPrecision(5)}
                  </Text>
                  <Text
                    style={[styles.cardDescription, styles.link]}
                    onPress={openInGoogleMaps}
                    accessibilityRole="link"
                  >
                    {LL.MapScreen.viewInGoogleMaps()}
                  </Text>
                </View>
              )}

              <Input
                placeholder="Business Name"
                value={businessName}
                onChangeText={setBusinessName}
                containerStyle={styles.marginBottom}
                inputStyle={styles.input}
                placeholderTextColor={sg.color.textMuted}
              />
              <Text style={styles.cardDescription}>
                {LL.MerchantSuggestModal.learnMore()}
              </Text>
              <View style={styles.cardActionsContainer}>
                <GaloyPrimaryButton
                  style={styles.marginBottom}
                  title={LL.common.request()}
                  onPress={onSubmit}
                />
                <GaloySecondaryButton title={LL.common.cancel()} onPress={closeModal} />
              </View>
            </View>
          </TouchableWithoutFeedback>
        </ScrollView>
      </Surface>
    </Modal>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    stableSatsImage: {
      width: "100%",
      height: 75,
      marginBottom: sg.space.sm,
    },
    scrollViewStyle: {
      paddingHorizontal: sg.space.lg,
    },
    modalCard: {
      marginVertical: 50,
    },
    cardTitle: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
      fontSize: sg.type.balanceFraction.size,
      letterSpacing: sg.type.balanceFraction.tracking,
      textAlign: "center",
      marginBottom: sg.space.xl,
    },
    cardDescription: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      marginBottom: sg.space.lg,
    },
    coordinates: {
      fontVariant: ["tabular-nums"],
    },
    link: {
      color: sg.color.accentText,
      fontFamily: sg.font.semibold,
    },
    input: {
      color: sg.color.text,
      fontFamily: sg.font.regular,
    },
    cardActionsContainer: {
      flexDirection: "column",
      paddingVertical: sg.space.lg,
    },
    marginBottom: {
      marginBottom: sg.space.lg,
    },
    topScreen: {
      justifyContent: "flex-start",
      margin: 0,
    },
  }
})
