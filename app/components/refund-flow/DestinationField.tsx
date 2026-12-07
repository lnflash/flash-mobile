import React from "react"
import { TextInput, TouchableWithoutFeedback, View } from "react-native"
import { makeStyles, useTheme, Text } from "@rneui/themed"
import Clipboard from "@react-native-clipboard/clipboard"
import Icon from "react-native-vector-icons/Ionicons"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// assets
import ScanIcon from "@app/assets/icons/scan.svg"

// utils
import { testProps } from "../../utils/testProps"

type Props = {
  destination?: string
  status: string
  validateDestination: () => void
  handleChangeText: (val: string) => void
  setDestination: (val: string) => void
  navigateToScanning: () => void
}

const DestinationField: React.FC<Props> = ({
  destination,
  status,
  validateDestination,
  handleChangeText,
  setDestination,
  navigateToScanning,
}) => {
  const sg = useStyleGuide()
  const styles = usestyles(sg)
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()

  const onPaste = async () => {
    const clipboard = await Clipboard.getString()
    setDestination(clipboard)
  }

  let inputContainerStyle
  switch (status) {
    case "invalid":
      inputContainerStyle = styles.errorInputContainer
      break
    case "valid":
      inputContainerStyle = styles.validInputContainer
      break
    default:
      inputContainerStyle = styles.enteringInputContainer
  }

  return (
    <View>
      <Text
        {...testProps(LL.SendBitcoinScreen.destination())}
        style={styles.fieldTitleText}
      >
        {LL.SendBitcoinScreen.destination()}
      </Text>

      <View style={[styles.fieldBackground, inputContainerStyle]}>
        <TextInput
          {...testProps(LL.SendBitcoinScreen.placeholder())}
          style={styles.input}
          placeholder={LL.SendBitcoinScreen.placeholder()}
          placeholderTextColor={colors.grey2}
          onChangeText={handleChangeText}
          value={destination}
          onSubmitEditing={validateDestination}
          selectTextOnFocus
          autoCapitalize="none"
          autoCorrect={false}
        />
        {/* <TouchableWithoutFeedback onPress={navigateToScanning}>
          <View style={styles.iconContainer}>
            <ScanIcon fill={colors.primary} />
          </View>
        </TouchableWithoutFeedback> */}
        <TouchableWithoutFeedback
          accessibilityRole="button"
          accessibilityLabel={LL.ScanningQRCodeScreen.pasteFromClipboard()}
          onPress={onPaste}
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
    </View>
  )
}

export default DestinationField

const usestyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  fieldBackground: {
    flexDirection: "row",
    borderStyle: "solid",
    overflow: "hidden",
    backgroundColor: sg.switchTrack.fill,
    borderRadius: sg.space.md,
    justifyContent: "center",
    alignItems: "center",
    minHeight: sg.size.rowHeight,
    marginBottom: sg.space.xs,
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
    color: sg.color.textMuted,
    marginBottom: sg.space.sm,
  },
  iconContainer: {
    width: sg.size.headerButton,
    justifyContent: "center",
    alignItems: "center",
  },
}))
