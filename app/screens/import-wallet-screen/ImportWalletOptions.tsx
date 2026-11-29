import { useStyleGuide } from "@app/rne-theme/style-guide"
import React from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"

import { Surface } from "@app/components/style-guide/surface"
import { SgIcon, SgIconName } from "@app/components/style-guide/sg-icon"
import { StackScreenProps } from "@react-navigation/stack"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { usePersistentStateContext } from "@app/store/persistent-state"

// types
import { RootStackParamList } from "@app/navigation/stack-param-lists"

type Props = StackScreenProps<RootStackParamList, "ImportWalletOptions">

const ImportWalletOptions: React.FC<Props> = ({ navigation, route }) => {
  const insideApp = route.params?.insideApp

  const { LL } = useI18nContext()
  const guide = useStyleGuide()
  const { isAdvanceMode } = usePersistentStateContext().persistentState

  const onImportBTCWallet = () => {
    navigation.navigate("ImportWallet", {
      insideApp,
    })
  }

  const onLoginWithPhone = () => {
    navigation.navigate("phoneFlow")
  }

  const onLoginWithEmail = () => {
    navigation.navigate("emailLoginInitiate")
  }

  const onLoginWithQRCode = () => {
    navigation.navigate("SignInViaQRCode")
  }

  const options: { icon: SgIconName; label: string; hint: string; press: () => void }[] =
    []
  if (insideApp) {
    if (isAdvanceMode) {
      options.push({
        icon: "shield",
        label: LL.ImportWalletOptions.recoveryPhrase(),
        hint: LL.ImportWalletOptions.importBTCWallet(),
        press: onImportBTCWallet,
      })
    }
  } else {
    options.push(
      {
        icon: "chat",
        label: LL.ImportWalletOptions.phone(),
        hint: LL.ImportWalletOptions.importUsingPhone(),
        press: onLoginWithPhone,
      },
      {
        icon: "mail",
        label: LL.ImportWalletOptions.email(),
        hint: LL.ImportWalletOptions.importUsingEmail(),
        press: onLoginWithEmail,
      },
      {
        icon: "scan",
        label: LL.ScanningQRCodeScreen.title(),
        hint: LL.ImportWalletOptions.scanOldPhone(),
        press: onLoginWithQRCode,
      },
    )
  }

  return (
    <ScrollView
      style={{ backgroundColor: guide.color.page }}
      contentContainerStyle={{ padding: guide.space.page }}
    >
      <Text
        accessibilityRole="header"
        style={[
          styles.heading,
          {
            fontFamily: guide.font.semibold,
            color: guide.color.text,
            marginBottom: guide.space.xl,
          },
        ]}
      >
        {insideApp
          ? LL.ImportWalletOptions.importOptions()
          : LL.ImportWalletOptions.loginOptions()}
      </Text>
      {options.length > 0 && (
        <Surface
          look={guide.list.surface}
          contentStyle={{ paddingHorizontal: guide.space.xl }}
        >
          {options.map(({ icon, label, hint, press }, index) => (
            <Pressable
              key={icon}
              onPress={press}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityHint={hint}
              style={({ pressed }) => [
                styles.row,
                {
                  gap: guide.space.lg,
                  paddingVertical: guide.space.xl,
                  borderTopWidth: index ? StyleSheet.hairlineWidth : 0,
                  borderTopColor: guide.color.divider,
                  opacity: pressed ? 0.72 : 1,
                },
              ]}
            >
              <View style={[styles.icon, { backgroundColor: guide.row.avatarFill }]}>
                <SgIcon name={icon} look={guide.row.glyph} size={guide.size.icon.row} />
              </View>
              <View style={[styles.copy, { gap: guide.space.xs }]}>
                <Text
                  style={{
                    color: guide.color.text,
                    fontFamily: guide.font.semibold,
                    fontSize: guide.type.button.size,
                  }}
                >
                  {label}
                </Text>
                <Text
                  style={{
                    color: guide.color.textMuted,
                    fontFamily: guide.font.medium,
                    fontSize: guide.type.caption.size,
                  }}
                >
                  {hint}
                </Text>
              </View>
              <SgIcon
                name="chevron"
                look={guide.list.headerIcon}
                size={guide.size.icon.row}
              />
            </Pressable>
          ))}
        </Surface>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  heading: { fontSize: 26 },
  row: { flexDirection: "row", alignItems: "center" },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1 },
})

export default ImportWalletOptions
