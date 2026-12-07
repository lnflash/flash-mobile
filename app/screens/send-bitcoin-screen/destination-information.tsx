import { ModalTooltip } from "@app/components/modal-tooltip/modal-tooltip"
import { useI18nContext } from "@app/i18n/i18n-react"
import { TranslationFunctions } from "@app/i18n/i18n-types"
import { useAppConfig } from "@app/hooks"
import React from "react"
import { View } from "react-native"
import { DestinationState, SendBitcoinDestinationState } from "./send-bitcoin-reducer"
import { IntraledgerPaymentDestination } from "@galoymoney/client"
import { InvalidDestinationReason } from "./payment-destination/index.types"
import { Text, makeStyles, useTheme } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"

const createToLnAddress = (lnDomain: string) => {
  return (handle: string) => {
    return `${handle}@${lnDomain}`
  }
}

const destinationStateToInformation = (
  sendBitcoinReducerState: SendBitcoinDestinationState,
  translate: TranslationFunctions,
  bankDetails: { bankName: string; lnDomain: string },
): {
  error?: string
  warning?: string
  information?: string
  infoTooltip?: { title: string; text: string }
  adviceTooltip?: { text: string }
} => {
  const { bankName, lnDomain } = bankDetails
  const toLnAddress = createToLnAddress(lnDomain)

  if (sendBitcoinReducerState.destinationState === DestinationState.Entering) {
    return {}
  }

  if (sendBitcoinReducerState.destinationState === DestinationState.Invalid) {
    switch (sendBitcoinReducerState.invalidDestination.invalidReason) {
      case InvalidDestinationReason.InvoiceExpired:
        return {
          error: translate.SendBitcoinDestinationScreen.expiredInvoice(),
        }
      case InvalidDestinationReason.WrongNetwork:
        return {
          error: translate.SendBitcoinDestinationScreen.wrongNetwork(),
        }
      case InvalidDestinationReason.InvalidAmount:
        return {
          error: translate.SendBitcoinDestinationScreen.invalidAmount(),
        }
      case InvalidDestinationReason.UsernameDoesNotExist:
        return {
          error: translate.SendBitcoinDestinationScreen.usernameDoesNotExist({
            lnAddress: toLnAddress(
              (
                sendBitcoinReducerState.invalidDestination
                  .invalidPaymentDestination as IntraledgerPaymentDestination
              ).handle,
            ),
            bankName,
          }),
          adviceTooltip: {
            text: translate.SendBitcoinDestinationScreen.usernameDoesNotExistAdvice(),
          },
        }
      case InvalidDestinationReason.SelfPayment:
        return {
          error: translate.SendBitcoinDestinationScreen.selfPaymentError({
            lnAddress: toLnAddress(
              (
                sendBitcoinReducerState.invalidDestination
                  .invalidPaymentDestination as IntraledgerPaymentDestination
              ).handle,
            ),
            bankName,
          }),
          adviceTooltip: {
            text: translate.SendBitcoinDestinationScreen.selfPaymentAdvice(),
          },
        }
      case InvalidDestinationReason.LnurlError ||
        InvalidDestinationReason.LnurlUnsupported:
        return {
          error: translate.SendBitcoinDestinationScreen.lnAddressError(),
          adviceTooltip: {
            text: translate.SendBitcoinDestinationScreen.lnAddressAdvice(),
          },
        }
      case InvalidDestinationReason.UnknownLightning:
        return {
          error: translate.SendBitcoinDestinationScreen.unknownLightning(),
        }
      case InvalidDestinationReason.UnknownOnchain:
        return {
          error: translate.SendBitcoinDestinationScreen.unknownOnchain(),
        }
      default:
        return {
          error: translate.SendBitcoinDestinationScreen.enterValidDestination(),
          adviceTooltip: {
            text: translate.SendBitcoinDestinationScreen.destinationOptions({ bankName }),
          },
        }
    }
  }
  if (
    sendBitcoinReducerState.destinationState === "valid" &&
    sendBitcoinReducerState.confirmationType?.type === "new-username"
  ) {
    return {
      warning: translate.SendBitcoinDestinationScreen.newBankAddressUsername({
        lnAddress: toLnAddress(sendBitcoinReducerState.confirmationType.username),
        bankName,
      }),
    }
  }

  return {}
}

export const DestinationInformation = ({
  destinationState,
}: {
  destinationState: SendBitcoinDestinationState
}) => {
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const {
    theme: { colors },
  } = useTheme()
  const { lnAddressHostname, name } = appConfig.galoyInstance
  const bankDetails = { lnDomain: lnAddressHostname, bankName: name }
  const information = destinationStateToInformation(destinationState, LL, bankDetails)
  return (
    <View style={styles.informationContainer} accessibilityLiveRegion="polite">
      {information.infoTooltip && (
        <ModalTooltip
          type="info"
          size={20}
          title={information.infoTooltip.title}
          text={information.infoTooltip.text}
        />
      )}
      {information.adviceTooltip && (
        <ModalTooltip type="advice" size={20} text={information.adviceTooltip.text} />
      )}
      <View style={styles.textContainer}>
        {information.information && (
          <Text style={styles.informationText}>{information.information}</Text>
        )}
        {information.error && (
          <Text color={colors.error} style={styles.messageText} accessibilityRole="alert">
            {information.error}
          </Text>
        )}
        {information.warning && (
          <Text color={colors.warning} style={styles.messageText}>
            {information.warning}
          </Text>
        )}
      </View>
    </View>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  informationContainer: {
    flexDirection: "row",
    alignItems: "flex-start",
    flexWrap: "wrap",
    gap: sg.space.sm,
    paddingHorizontal: sg.space.xs,
    minHeight: sg.type.label.size * 1.4,
  },
  informationText: {
    paddingLeft: sg.space.xs,
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
  },
  messageText: {
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    lineHeight: sg.type.label.size * 1.4,
  },
  textContainer: {
    flex: 1,
  },
}))
