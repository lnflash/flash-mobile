import React, { useState } from "react"
import { View, Alert, TouchableOpacity } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { CountryCode } from "react-native-country-picker-modal"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useI18nContext } from "@app/i18n/i18n-react"
import {
  parsePhoneNumber,
  CountryCode as PhoneNumberCountryCode,
} from "libphonenumber-js/mobile"
import validator from "validator"
import { useCreateInviteMutation, InviteMethod } from "@app/graphql/generated"
import Icon from "react-native-vector-icons/Ionicons"

// components
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { EmailInput, PhoneNumberInput } from "@app/components/input"
import { ContactPicker } from "@app/components/contact-picker"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type Props = StackScreenProps<RootStackParamList, "InviteFriend">
type InputMethod = "contacts" | "phone" | "email"

const InviteFriend: React.FC<Props> = ({ navigation }) => {
  const { LL } = useI18nContext()
  const styles = useStyles()
  const sg = useStyleGuide()

  // State for input method selection
  const [inputMethod, setInputMethod] = useState<InputMethod>("contacts")

  // State for different input types
  const [countryCode, setCountryCode] = useState<CountryCode | undefined>("JM")
  const [phoneNumber, setPhoneNumber] = useState<string | undefined>()
  const [email, setEmail] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [showContactPicker, setShowContactPicker] = useState(false)

  const [createInvite] = useCreateInviteMutation()

  const handleContactSelect = (selectedValue: string, type: "phone" | "email") => {
    if (type === "email") {
      // Handle email selection
      setEmail(selectedValue)
      setInputMethod("email")
    } else {
      // Handle phone number selection
      try {
        const parsed = parsePhoneNumber(selectedValue)
        if (parsed && parsed.isValid()) {
          setCountryCode(parsed.country as CountryCode)
          setPhoneNumber(parsed.nationalNumber)
          // Automatically switch to phone tab after selecting contact
          setInputMethod("phone")
        } else {
          // If parsing fails, just set the raw number
          const cleanNumber = selectedValue.replace(/[^\d+]/g, "")
          if (cleanNumber.startsWith("+")) {
            // Try to extract country code from international format
            // Handle common Caribbean countries with +1
            if (cleanNumber.startsWith("+1876")) {
              setCountryCode("JM" as CountryCode)
              setPhoneNumber(cleanNumber.replace("+1", ""))
            } else if (cleanNumber.startsWith("+1868")) {
              setCountryCode("TT" as CountryCode)
              setPhoneNumber(cleanNumber.replace("+1", ""))
            } else if (cleanNumber.startsWith("+1246")) {
              setCountryCode("BB" as CountryCode)
              setPhoneNumber(cleanNumber.replace("+1", ""))
            } else if (cleanNumber.startsWith("+1")) {
              // Default to US for other +1 numbers
              setCountryCode("US" as CountryCode)
              setPhoneNumber(cleanNumber.replace("+1", ""))
            } else {
              // Remove + and set as phone number
              setPhoneNumber(cleanNumber.replace("+", ""))
            }
          } else {
            setPhoneNumber(cleanNumber)
          }
          // Switch to phone tab
          setInputMethod("phone")
        }
      } catch (error) {
        console.error("Error parsing contact phone number:", error)
        // Just set the number as-is
        const cleanNumber = selectedValue.replace(/[^\d]/g, "")
        setPhoneNumber(cleanNumber)
        setInputMethod("phone")
      }
    }
    setShowContactPicker(false)
  }

  const onSubmit = async () => {
    // Validate inputs based on selected method
    let contact = ""
    let method: InviteMethod = InviteMethod.Email

    if (inputMethod === "email") {
      if (email && validator.isEmail(email)) {
        contact = email
        method = InviteMethod.Email
      } else {
        Alert.alert("Error", "Please enter a valid email address")
        return
      }
    } else if (inputMethod === "phone" || inputMethod === "contacts") {
      if (countryCode && phoneNumber) {
        const parsedPhoneNumber = parsePhoneNumber(
          phoneNumber,
          countryCode as PhoneNumberCountryCode,
        )
        if (parsedPhoneNumber?.isValid()) {
          contact = parsedPhoneNumber.format("E.164")
          method = InviteMethod.Whatsapp
        } else {
          Alert.alert("Error", "Please enter a valid phone number")
          return
        }
      } else {
        Alert.alert("Error", "Please enter a phone number")
        return
      }
    }

    if (!contact) {
      Alert.alert("Error", "Please enter contact information")
      return
    }

    // Send invite
    setLoading(true)
    try {
      const { data } = await createInvite({
        variables: {
          input: {
            contact,
            method,
          },
        },
      })

      if (data?.createInvite?.invite) {
        navigation.navigate("InviteFriendSuccess", {
          contact: data.createInvite.invite.contact,
          method: data.createInvite.invite.method,
        })
      } else if (data?.createInvite?.errors && data.createInvite.errors.length > 0) {
        Alert.alert("Error", data.createInvite.errors[0])
      }
    } catch (error) {
      console.error("Error sending invite:", error)
      Alert.alert("Error", "Unable to send invitation. Please try again.")
    } finally {
      setLoading(false)
    }
  }

  const isButtonDisabled = () => {
    if (loading) return true

    if (inputMethod === "email") {
      return !email || !validator.isEmail(email)
    } else if (inputMethod === "phone" || inputMethod === "contacts") {
      return !phoneNumber || phoneNumber.length === 0
    }

    return true
  }

  // Method circles: the chosen one is raised, the others sit recessed. Green
  // stays reserved for the Invite action.
  const circleLook = (active: boolean) => ({
    ...(active ? sg.secondaryButton.surface : sg.switchTrack),
    radius: sg.size.actionHeight / 2,
  })
  const iconColor = (active: boolean) =>
    active ? sg.secondaryButton.icon.color : sg.color.textMuted

  const renderInputContent = () => {
    switch (inputMethod) {
      case "contacts":
        return (
          <View style={styles.inputContent}>
            <TouchableOpacity
              style={styles.selectContactButton}
              accessibilityRole="button"
              onPress={() => setShowContactPicker(true)}
            >
              <Surface look={sg.list.surface} contentStyle={styles.selectContactContent}>
                <Surface
                  look={sg.nameCard.avatar.surface}
                  style={styles.selectContactBadge}
                  contentStyle={styles.centered}
                >
                  <Icon
                    name="people-outline"
                    size={sg.nameCard.avatar.iconSize}
                    color={styles.selectContactIcon.color}
                  />
                </Surface>
                <Text style={styles.selectContactText}>
                  {phoneNumber || email
                    ? phoneNumber
                      ? `Phone: ${phoneNumber}`
                      : `Email: ${email}`
                    : "Tap to select from contacts"}
                </Text>
                <Text style={styles.selectContactSubtext}>
                  Choose a friend from your phone's contact list
                </Text>
              </Surface>
            </TouchableOpacity>
          </View>
        )

      case "phone":
        return (
          <View style={styles.inputContent}>
            <PhoneNumberInput
              title=""
              countryCode={countryCode}
              phoneNumber={phoneNumber}
              setCountryCode={setCountryCode}
              setPhoneNumber={setPhoneNumber}
            />

            {/* WhatsApp indicator */}
            <View style={styles.whatsappIndicatorRow}>
              <Surface
                look={sg.cardPill.surface}
                style={styles.whatsappIndicatorSurface}
                contentStyle={styles.whatsappIndicator}
              >
                <Icon
                  name="logo-whatsapp"
                  size={sg.size.icon.prompt}
                  color={sg.row.glyph.color}
                  importantForAccessibility="no"
                />
                <Text style={styles.whatsappText}>
                  Invitation will be sent via WhatsApp
                </Text>
              </Surface>
            </View>
          </View>
        )

      case "email":
        return (
          <View style={styles.inputContent}>
            <EmailInput title="" email={email} setEmail={setEmail} />
            <Text style={styles.inputHint}>
              We'll send an invitation link to this email address
            </Text>
          </View>
        )

      default:
        return null
    }
  }

  return (
    <Screen preset="scroll" style={styles.screenStyle} backgroundColor={sg.color.page}>
      <View style={styles.main}>
        {/* Header */}
        <View style={styles.header}>
          <Text type="h1" bold style={styles.title} accessibilityRole="header">
            {LL.InviteFriend.title()}
          </Text>
          <Text type="p1" style={styles.subtitle}>
            {LL.InviteFriend.subtitle()}
          </Text>
        </View>

        {/* Icon-based Method Selector */}
        <View style={styles.selectorContainer}>
          <Text style={styles.selectorTitle}>Choose how to invite:</Text>
          <View style={styles.iconSelector}>
            <TouchableOpacity
              style={[
                styles.iconButton,
                inputMethod === "contacts" && styles.iconButtonActive,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: inputMethod === "contacts" }}
              onPress={() => setInputMethod("contacts")}
            >
              <Surface
                look={circleLook(inputMethod === "contacts")}
                style={styles.iconCircle}
                contentStyle={styles.centered}
              >
                <Icon
                  name="people"
                  size={sg.size.icon.action}
                  color={iconColor(inputMethod === "contacts")}
                />
              </Surface>
              <Text
                style={[
                  styles.iconLabel,
                  inputMethod === "contacts" && styles.iconLabelActive,
                ]}
              >
                Contacts
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.iconButton,
                inputMethod === "phone" && styles.iconButtonActive,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: inputMethod === "phone" }}
              onPress={() => setInputMethod("phone")}
            >
              <Surface
                look={circleLook(inputMethod === "phone")}
                style={styles.iconCircle}
                contentStyle={styles.centered}
              >
                <Icon
                  name="logo-whatsapp"
                  size={sg.size.icon.action}
                  color={iconColor(inputMethod === "phone")}
                />
              </Surface>
              <Text
                style={[
                  styles.iconLabel,
                  inputMethod === "phone" && styles.iconLabelActive,
                ]}
              >
                WhatsApp
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.iconButton,
                inputMethod === "email" && styles.iconButtonActive,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: inputMethod === "email" }}
              onPress={() => setInputMethod("email")}
            >
              <Surface
                look={circleLook(inputMethod === "email")}
                style={styles.iconCircle}
                contentStyle={styles.centered}
              >
                <Icon
                  name="mail"
                  size={sg.size.icon.action}
                  color={iconColor(inputMethod === "email")}
                />
              </Surface>
              <Text
                style={[
                  styles.iconLabel,
                  inputMethod === "email" && styles.iconLabelActive,
                ]}
              >
                Email
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Input Content Area */}
        <View style={styles.inputContainer}>{renderInputContent()}</View>
      </View>

      {/* Submit Button */}
      <PrimaryBtn
        label={LL.InviteFriend.invite()}
        onPress={onSubmit}
        loading={loading}
        disabled={isButtonDisabled()}
        btnStyle={styles.submitButton}
      />

      {/* The user's own invite history + earnings */}
      <TouchableOpacity
        style={styles.myReferralsLink}
        accessibilityRole="button"
        onPress={() => navigation.navigate("MyReferrals")}
      >
        <Text type="p2" bold color={sg.color.text} style={styles.myReferralsText}>
          {LL.MyReferrals.viewMine()}
        </Text>
        <Icon
          name="chevron-forward"
          size={sg.size.icon.row}
          color={sg.color.textMuted}
          importantForAccessibility="no"
        />
      </TouchableOpacity>

      {/* Contact Picker Modal */}
      <ContactPicker
        visible={showContactPicker}
        onClose={() => setShowContactPicker(false)}
        onSelectContact={handleContactSelect}
      />
    </Screen>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    screenStyle: {
      padding: sg.space.page,
      flexGrow: 1,
    },
    // Grows but never shrinks: with "flex: 1" tall content (large text, a small
    // phone) ran under the buttons below it and could not be scrolled to.
    main: {
      flexGrow: 1,
    },
    header: {
      marginBottom: sg.space.page + sg.space.xs,
      gap: sg.space.sm,
    },
    title: {
      color: sg.color.text,
      fontFamily: sg.font.bold,
    },
    subtitle: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
    },
    selectorContainer: {
      marginBottom: sg.space.page + sg.space.lg,
    },
    selectorTitle: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      color: sg.color.text,
      marginBottom: sg.space.page,
      textAlign: "center",
    },
    iconSelector: {
      flexDirection: "row",
      justifyContent: "space-around",
      paddingHorizontal: sg.space.md,
    },
    iconButton: {
      alignItems: "center",
      minWidth: sg.size.moreItemWidth,
      minHeight: sg.size.headerButton,
      gap: sg.space.sm,
    },
    iconButtonActive: {
      opacity: 1,
    },
    // A Surface centred in a column needs its size on `style`. Sized only through
    // `contentStyle`, its outer view fills all the height the screen offers.
    iconCircle: {
      width: sg.size.actionHeight,
      height: sg.size.actionHeight,
    },
    centered: {
      alignItems: "center",
      justifyContent: "center",
    },
    iconLabel: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      color: sg.color.textMuted,
    },
    iconLabelActive: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
    },
    inputContainer: {
      minHeight: sg.size.heroHeight - sg.size.headerHeight - sg.space.page,
      marginBottom: sg.space.page + sg.space.xs,
    },
    inputContent: {
      paddingTop: sg.space.xl,
    },
    selectContactButton: {
      minHeight: sg.size.headerButton,
    },
    selectContactContent: {
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: sg.space.page + sg.space.lg,
      paddingHorizontal: sg.space.page,
      gap: sg.space.sm,
    },
    selectContactBadge: {
      width: sg.nameCard.avatar.size,
      height: sg.nameCard.avatar.size,
      marginBottom: sg.space.sm,
    },
    selectContactIcon: {
      color: sg.nameCard.avatar.icon.color,
    },
    selectContactText: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.button.size,
      color: sg.color.text,
      textAlign: "center",
      fontVariant: ["tabular-nums"],
    },
    selectContactSubtext: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      color: sg.color.textMuted,
      textAlign: "center",
    },
    // Centred by a row, so the pill keeps the height of its text.
    whatsappIndicatorRow: {
      flexDirection: "row",
      justifyContent: "center",
      marginTop: sg.space.xl,
    },
    whatsappIndicatorSurface: {
      flexShrink: 1,
    },
    whatsappIndicator: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      minHeight: sg.size.cardPillHeight - sg.space.sm,
      paddingHorizontal: sg.space.xl,
      gap: sg.space.sm,
    },
    whatsappText: {
      flexShrink: 1,
      fontFamily: sg.font.medium,
      fontSize: sg.type.rowTitle.size,
      color: sg.color.text,
    },
    inputHint: {
      marginTop: sg.space.lg,
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      color: sg.color.textMuted,
      textAlign: "center",
      paddingHorizontal: sg.space.xl,
    },
    myReferralsLink: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      minHeight: sg.size.headerButton,
      gap: sg.space.xs,
    },
    myReferralsText: {
      fontFamily: sg.font.semibold,
    },
    submitButton: {
      marginBottom: sg.space.md,
      minHeight: sg.size.headerButton,
    },
  }
})

export default InviteFriend
