import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useState } from "react"
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  TouchableOpacity,
  View,
} from "react-native"
import { Icon, Text, makeStyles, useTheme } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { useI18nContext } from "@app/i18n/i18n-react"

import { InputField } from "@app/components/account-upgrade-flow"
import { PrimaryBtn } from "@app/components/buttons"
import { ButtonGroup } from "@app/components/button-group"

import BridgeKycRejection from "./BridgeKycRejection"

type BridgeKycModalProps = {
  visible: boolean
  // The last check was rejected: say why above the form.
  rejected?: boolean
  onClose: () => void
  onSubmit: (data: { fullName: string; email: string; kycType: string }) => void
}

const BridgeKycModal: React.FC<BridgeKycModalProps> = ({
  visible,
  rejected,
  onClose,
  onSubmit,
}) => {
  const styles = useStyles()
  const { colors, mode } = useTheme().theme
  const bottom = useSafeAreaInsets().bottom
  const { LL } = useI18nContext()

  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [kycType, setKycType] = useState("")

  const [fullNameErr, setFullNameErr] = useState<string | undefined>()
  const [emailErr, setEmailErr] = useState<string | undefined>()
  const [kycTypeErr, setKycTypeErr] = useState<string | undefined>()

  const kycTypeButtons = [
    { id: "individual", text: LL.BridgeKyc.individual() },
    { id: "business", text: LL.BridgeKyc.business() },
  ]

  const validate = (): boolean => {
    let isValid = true

    if (!fullName.trim()) {
      setFullNameErr(LL.BridgeKyc.fullNameRequired())
      isValid = false
    }

    if (!email.trim()) {
      setEmailErr(LL.BridgeKyc.emailRequired())
      isValid = false
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setEmailErr(LL.BridgeKyc.invalidEmail())
      isValid = false
    }

    if (!kycType) {
      setKycTypeErr(LL.BridgeKyc.kycTypeRequired())
      isValid = false
    }

    return isValid
  }

  const handleSubmit = () => {
    if (!validate()) return
    onSubmit({ fullName: fullName.trim(), email: email.trim(), kycType })
  }

  const handleClose = () => {
    setFullName("")
    setEmail("")
    setKycType("")
    setFullNameErr(undefined)
    setEmailErr(undefined)
    setKycTypeErr(undefined)
    onClose()
  }

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={handleClose}
    >
      <TouchableOpacity
        style={[
          styles.backdrop,
          {
            backgroundColor: mode === "dark" ? "rgba(57,57,57,.7)" : "rgba(0,0,0,.5)",
          },
        ]}
        activeOpacity={1}
        onPress={handleClose}
      >
        <KeyboardAvoidingView
          // Android: `undefined` on purpose. This sheet lives in a core Modal,
          // and ModalKeyboardInsets.kt lifts every Modal window above the
          // keyboard. A JS behavior here would stack on top of that. ENG-605.
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={-30}
          style={styles.keyboardAvoid}
        >
          <View
            style={[
              styles.modalContainer,
              { backgroundColor: colors.white, paddingBottom: bottom || 20 },
            ]}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.modalHeader}>
              <Text type="h01">{LL.BridgeKyc.title()}</Text>
              <TouchableOpacity style={styles.closeBtn} onPress={handleClose}>
                <Icon name="close" size={30} color={colors.black} type="ionicon" />
              </TouchableOpacity>
            </View>

            <ScrollView bounces={false} keyboardShouldPersistTaps="handled">
              {rejected && <BridgeKycRejection />}
              <Text type="p2" color={colors.grey2} style={styles.description}>
                {LL.BridgeKyc.description()}
              </Text>

              <InputField
                label={LL.BridgeKyc.fullName()}
                placeholder={LL.BridgeKyc.fullNamePlaceholder()}
                value={fullName}
                errorMsg={fullNameErr}
                autoCapitalize="words"
                onChangeText={(val) => {
                  setFullNameErr(undefined)
                  setFullName(val)
                }}
              />

              <InputField
                label={LL.BridgeKyc.email()}
                placeholder={LL.BridgeKyc.emailPlaceholder()}
                value={email}
                errorMsg={emailErr}
                autoCapitalize="none"
                keyboardType="email-address"
                onChangeText={(val) => {
                  setEmailErr(undefined)
                  setEmail(val)
                }}
              />

              <WalletSection style={styles.kycTypeWrapper}>
                <Text type="bl" bold>
                  {LL.BridgeKyc.kycType()}
                </Text>
                <ButtonGroup
                  buttons={kycTypeButtons}
                  selectedId={kycType}
                  onPress={(id) => {
                    setKycTypeErr(undefined)
                    setKycType(id)
                  }}
                  style={styles.kycTypeRow}
                />
                {!!kycTypeErr && (
                  <Text type="caption" color={colors.red}>
                    {kycTypeErr}
                  </Text>
                )}
              </WalletSection>
            </ScrollView>

            <PrimaryBtn
              label={LL.BridgeKyc.submit()}
              onPress={handleSubmit}
              btnStyle={styles.submitBtn}
            />
          </View>
        </KeyboardAvoidingView>
      </TouchableOpacity>
    </Modal>
  )
}

export default BridgeKycModal

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    backdrop: {
      flex: 1,
      justifyContent: "flex-end",
    },
    // The sheet may not outgrow the screen: past this the form scrolls.
    keyboardAvoid: {
      flexShrink: 1,
      justifyContent: "flex-end",
      maxHeight: "92%",
    },
    modalContainer: {
      flexShrink: 1,
      backgroundColor: g.sheet.surface.fill ?? g.list.surface.fill,
      borderTopLeftRadius: g.sheet.surface.radius,
      borderTopRightRadius: g.sheet.surface.radius,
      paddingTop: 20,
      paddingHorizontal: 20,
    },
    modalHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 15,
    },
    closeBtn: {
      minHeight: g.size.headerButton,
      padding: 5,
    },
    description: {
      color: g.color.textMuted,
      fontFamily: g.font.regular,
      marginBottom: 20,
    },
    submitBtn: {
      marginTop: 10,
    },
    kycTypeWrapper: {
      marginBottom: 15,
    },
    kycTypeRow: {
      marginTop: 5,
      marginBottom: 2,
    },
  }
})
