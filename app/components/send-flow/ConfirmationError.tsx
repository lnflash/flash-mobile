import React from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  paymentError?: string
  invalidAmountErrorMessage?: string
}

const ConfirmationError: React.FC<Props> = ({
  paymentError,
  invalidAmountErrorMessage,
}) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  const errorMessage = paymentError || invalidAmountErrorMessage

  if (!!errorMessage) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorText}>{errorMessage}</Text>
      </View>
    )
  } else {
    return null
  }
}

export default ConfirmationError

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  errorContainer: {
    marginVertical: sg.space.md,
    paddingHorizontal: sg.space.page,
  },
  errorText: {
    color: colors.error,
    textAlign: "center",
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
  },
}))
