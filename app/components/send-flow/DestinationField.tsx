import React from "react"
import { TextInput, TouchableWithoutFeedback, View } from "react-native"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { makeStyles, Text } from "@rneui/themed"
import Clipboard from "@react-native-clipboard/clipboard"
import { useNavigation } from "@react-navigation/native"
import Icon from "react-native-vector-icons/Ionicons"
import { useI18nContext } from "@app/i18n/i18n-react"
import { StackNavigationProp } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"

// utils
import { toastShow } from "@app/utils/toast"
import { testProps } from "../../utils/testProps"

type Props = {
  validateDestination: (val: string) => void
  handleChangeText: (val: string) => void
  destinationState: any
  dispatchDestinationStateAction: any
  /** The keyboard's submit key: check the destination and go on, as Next does. */
  onSubmit?: () => void
}

const DestinationField: React.FC<Props> = ({
  validateDestination,
  handleChangeText,
  destinationState,
  dispatchDestinationStateAction,
  onSubmit,
}) => {
  const sg = useStyleGuide()
  const styles = usestyles(sg)
  const { LL } = useI18nContext()
  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, "sendBitcoinDestination">>()

  let inputContainerStyle
  switch (destinationState.destinationState) {
    case "entering":
    case "validating":
      inputContainerStyle = styles.enteringInputContainer
      break
    case "invalid":
      inputContainerStyle = styles.errorInputContainer
      break
    case "valid":
      if (!destinationState.confirmationType) {
        inputContainerStyle = styles.validInputContainer
        break
      }
      inputContainerStyle = styles.warningInputContainer
      break
    case "requires-confirmation":
      inputContainerStyle = styles.warningInputContainer
  }

  return (
    <View>
      <Text
        {...testProps(LL.SendBitcoinScreen.destination())}
        style={styles.fieldTitleText}
      >
        {LL.SendBitcoinScreen.destination()}
      </Text>

      <Surface look={sg.list.surface} style={styles.surface}>
        <View style={[styles.fieldBackground, inputContainerStyle]}>
          <TextInput
            {...testProps(LL.SendBitcoinScreen.placeholder())}
            style={styles.input}
            placeholder={LL.SendBitcoinScreen.placeholder()}
            placeholderTextColor={sg.color.textMuted}
            onChangeText={handleChangeText}
            value={destinationState.unparsedDestination}
            onSubmitEditing={() => {
              if (!destinationState.unparsedDestination) return
              // As the Next button: nothing while the destination is being
              // checked, is invalid, or is waiting on the warning.
              const canGoOn =
                destinationState.destinationState === "entering" ||
                destinationState.destinationState === "valid"
              if (onSubmit) return canGoOn ? onSubmit() : undefined
              return (
                validateDestination &&
                validateDestination(destinationState.unparsedDestination)
              )
            }}
            returnKeyType="next"
            selectTextOnFocus
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TouchableWithoutFeedback
            accessibilityRole="button"
            accessibilityLabel={LL.HomeScreen.scan()}
            onPress={() => navigation.navigate("scanningQRCode")}
          >
            <View style={styles.iconContainer}>
              <SgIcon name="scan" size={sg.size.icon.header} look={sg.headerIcon} />
            </View>
          </TouchableWithoutFeedback>
          <TouchableWithoutFeedback
            accessibilityRole="button"
            accessibilityLabel={LL.ScanningQRCodeScreen.pasteFromClipboard()}
            onPress={async () => {
              try {
                const clipboard = await Clipboard.getString()
                dispatchDestinationStateAction({
                  type: "set-unparsed-destination",
                  payload: {
                    unparsedDestination: clipboard,
                  },
                })
                validateDestination && (await validateDestination(clipboard))
              } catch (err) {
                if (err instanceof Error) {
                  getCrashlytics().recordError(err)
                }
                toastShow({
                  type: "error",
                  message: (translations) =>
                    translations.SendBitcoinDestinationScreen.clipboardError(),
                  currentTranslation: LL,
                })
              }
            }}
          >
            <View style={styles.iconContainer}>
              <Icon
                name="clipboard-outline"
                color={sg.color.accent}
                size={sg.size.icon.header}
              />
            </View>
          </TouchableWithoutFeedback>
        </View>
      </Surface>
    </View>
  )
}

export default DestinationField

const usestyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  surface: {
    width: "100%",
  },
  fieldBackground: {
    flexDirection: "row",
    borderStyle: "solid",
    borderWidth: 1,
    borderColor: "transparent",
    overflow: "hidden",
    borderRadius: sg.space.md,
    justifyContent: "center",
    alignItems: "center",
    minHeight: sg.size.rowHeight,
  },
  enteringInputContainer: {},
  errorInputContainer: {
    borderColor: colors.error,
    borderWidth: 1,
  },
  validInputContainer: {
    borderColor: colors.green,
    borderWidth: 1,
  },
  warningInputContainer: {
    borderColor: colors.warning,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    paddingHorizontal: sg.space.lg,
    color: sg.color.text,
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
  },
  fieldTitleText: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.rowTitle.size,
    color: sg.color.text,
    marginBottom: sg.space.sm,
  },
  iconContainer: {
    width: sg.size.headerButton,
    height: sg.size.headerButton,
    justifyContent: "center",
    alignItems: "center",
  },
}))
