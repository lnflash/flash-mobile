import { useAppConfig } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Text, makeStyles, useTheme } from "@rneui/themed"
import React, { Dispatch, useCallback } from "react"
import { View } from "react-native"
import { testProps } from "../../utils/testProps"
import {
  SendBitcoinDestinationAction,
  SendBitcoinDestinationState,
} from "./send-bitcoin-reducer"
import CustomModal from "@app/components/custom-modal/custom-modal"
import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

const LONG_IDENTIFIER = 100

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

  const confirmDestination = useCallback(() => {
    dispatchDestinationStateAction({
      type: "set-confirmed",
      payload: { unparsedDestination: destinationState.unparsedDestination },
    })
  }, [destinationState, dispatchDestinationStateAction])

  if (destinationState.destinationState !== "requires-confirmation") return null

  let warningMessage = ""
  let identifier = ""

  if (destinationState.confirmationType.type === "new-username") {
    const lnAddress = destinationState.confirmationType.username + "@" + lnDomain
    identifier = lnAddress
    warningMessage = LL.SendBitcoinDestinationScreen.confirmModal.warning({ bankName })
  } else if (destinationState.confirmationType.type === "external-destination") {
    identifier = destinationState.confirmationType.address
    warningMessage = LL.SendBitcoinDestinationScreen.confirmModal.externalWarning({
      bankName,
    })
  }

  const goBack = () => {
    dispatchDestinationStateAction({
      type: "set-unparsed-destination",
      payload: { unparsedDestination: destinationState.unparsedDestination },
    })
  }

  // A long invoice keeps its start and its end, with the gap marked: Android
  // cannot ellipsize the middle of a multi-line text.
  const shownIdentifier =
    identifier.length > LONG_IDENTIFIER
      ? `${identifier.slice(0, 40)} … ${identifier.slice(-40)}`
      : identifier

  // The stop stays: the address is shown to be read (a long invoice keeps its start and end, so the warning above stays on screen), and the one button
  // is the confirmation (it replaces a tick box plus the same button).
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
        <Surface
          look={sg.list.surface}
          style={styles.addressSurface}
          contentStyle={styles.addressContainer}
        >
          <Text
            {...testProps("confirm-destination-address")}
            type={"p2"}
            style={styles.addressText}
          >
            {shownIdentifier}
          </Text>
        </Surface>
      }
      primaryButtonOnPress={confirmDestination}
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
  addressSurface: {
    width: "100%",
    marginTop: sg.space.lg,
  },
  addressContainer: {
    minHeight: sg.size.rowHeight,
    justifyContent: "center",
    paddingHorizontal: sg.space.md,
    paddingVertical: sg.space.sm,
  },
  addressText: {
    textAlign: "center",
    color: sg.color.text,
    fontFamily: sg.font.semibold,
  },
}))
