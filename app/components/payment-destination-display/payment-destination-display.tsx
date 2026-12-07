import React from "react"
import { StyleSheet, ActivityIndicator, Text } from "react-native"
import { useAppConfig } from "@app/hooks"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export const PaymentDestinationDisplay = ({
  destination,
  paymentType,
}: {
  destination?: string
  paymentType?: string
}) => {
  const sg = useStyleGuide()
  const {
    appConfig: {
      galoyInstance: { lnAddressHostname: lnDomain },
    },
  } = useAppConfig()

  if (!destination) {
    return <ActivityIndicator color={sg.color.textMuted} />
  }

  const short = destination.length < 40
  const display =
    short && paymentType === "intraledger" ? `${destination}@${lnDomain}` : destination

  // Keep both ends easy to check while allowing the complete destination to wrap.
  return (
    <Text
      accessibilityLabel={display}
      textBreakStrategy="simple"
      style={{
        ...paymentLayout.shrink1,
        color: sg.color.text,
        fontFamily: sg.font.medium,
        fontSize: sg.type.label.size,
      }}
    >
      {short ? (
        display
      ) : (
        <>
          <Text style={{ fontFamily: sg.font.bold }}>{destination.slice(0, 6)}</Text>
          {destination.slice(6, -6)}
          <Text style={{ fontFamily: sg.font.bold }}>{destination.slice(-6)}</Text>
        </>
      )}
    </Text>
  )
}

const paymentLayout = StyleSheet.create({
  shrink1: { flexShrink: 1 },
})
