import { useAppConfig } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { CheckBox, Text, makeStyles, useTheme } from "@rneui/themed"
import React, { Dispatch, useCallback, useState } from "react"
import { View, TouchableOpacity } from "react-native"
import { testProps } from "../../utils/testProps"
import {
  SendBitcoinDestinationAction,
  SendBitcoinDestinationState,
} from "./send-bitcoin-reducer"
import CustomModal from "@app/components/custom-modal/custom-modal"
import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export type ConfirmDestinationModalProps = {
  destinationState: SendBitcoinDestinationState
  dispatchDestinationStateAction: Dispatch<SendBitcoinDestinationAction>
}

export const ConfirmDestinationModal: React.FC<ConfirmDestinationModalProps> = ({
  destinationState,
  dispatchDestinationStateAction,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const { lnAddressHostname: lnDomain, name: bankName } = appConfig.galoyInstance
  const [confirmationEnabled, setConfirmationEnabled] = useState(false)

  const confirmDestination = useCallback(() => {
    dispatchDestinationStateAction({
      type: "set-confirmed",
      payload: { unparsedDestination: destinationState.unparsedDestination },
    })
  }, [destinationState, dispatchDestinationStateAction])

  if (destinationState.destinationState !== "requires-confirmation") return null

  let checkBoxLabel = ""
  let warningMessage = ""
  let identifier = ""

  if (destinationState.confirmationType.type === "new-username") {
    const lnAddress = destinationState.confirmationType.username + "@" + lnDomain
    identifier = lnAddress
    warningMessage = LL.SendBitcoinDestinationScreen.confirmModal.warning({ bankName })
    checkBoxLabel = LL.SendBitcoinDestinationScreen.confirmModal.checkBox({ lnAddress })
  } else if (destinationState.confirmationType.type === "external-destination") {
    identifier = destinationState.confirmationType.address
    warningMessage = LL.SendBitcoinDestinationScreen.confirmModal.externalWarning({
      bankName,
    })
    checkBoxLabel = LL.SendBitcoinDestinationScreen.confirmModal.externalCheckBox({
      address: identifier,
    })
  }

  const goBack = () => {
    dispatchDestinationStateAction({
      type: "set-unparsed-destination",
      payload: { unparsedDestination: destinationState.unparsedDestination },
    })
  }

  return (
    <CustomModal
      isVisible={destinationState.destinationState === "requires-confirmation"}
      toggleModal={goBack}
      title={LL.SendBitcoinDestinationScreen.confirmModal.title()}
      image={<GaloyIcon name="info" size={100} color={colors.primary3} />}
      body={
        <View style={styles.body}>
          <Text type={"p2"} color={colors.warning} style={styles.warningText}>
            {warningMessage}
          </Text>
        </View>
      }
      nonScrollingContent={
        <TouchableOpacity
          style={styles.checkBoxTouchable}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: confirmationEnabled }}
          onPress={() => setConfirmationEnabled(!confirmationEnabled)}
        >
          <Surface
            look={sg.list.surface}
            style={styles.checkBoxSurface}
            contentStyle={styles.checkBoxContainer}
          >
            <CheckBox
              {...testProps(checkBoxLabel)}
              containerStyle={styles.checkBox}
              checked={confirmationEnabled}
              iconType="ionicon"
              checkedIcon={"checkbox"}
              uncheckedIcon={"square-outline"}
              onPress={() => setConfirmationEnabled(!confirmationEnabled)}
            />
            <Text type={"p2"} style={styles.checkBoxText}>
              <Text type={"p2"} style={styles.checkBoxText}>
                {checkBoxLabel}
              </Text>
            </Text>
          </Surface>
        </TouchableOpacity>
      }
      primaryButtonOnPress={confirmDestination}
      primaryButtonDisabled={!confirmationEnabled}
      primaryButtonTitle={LL.SendBitcoinDestinationScreen.confirmModal.confirmButton()}
      secondaryButtonTitle={LL.common.back()}
      secondaryButtonOnPress={goBack}
    />
  )
}

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  modalCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 18,
  },
  warningText: {
    textAlign: "center",
    fontFamily: sg.font.regular,
  },
  body: {
    rowGap: sg.space.lg,
  },
  buttonContainer: {
    rowGap: 12,
  },
  titleContainer: {
    marginBottom: 12,
  },
  checkBox: {
    paddingLeft: 0,
    backgroundColor: "transparent",
  },
  checkBoxTouchable: {
    marginTop: sg.space.lg,
  },
  checkBoxSurface: {
    width: "100%",
  },
  checkBoxContainer: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: sg.space.sm,
    minHeight: sg.size.rowHeight,
    paddingRight: sg.space.md,
  },
  checkBoxText: {
    flex: 1,
    color: sg.color.text,
    fontFamily: sg.font.medium,
  },
}))
