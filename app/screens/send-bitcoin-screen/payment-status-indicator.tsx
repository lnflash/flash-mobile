import * as React from "react"

import { useI18nContext } from "@app/i18n/i18n-react"
import { GaloyIcon } from "@app/components/atomic/galoy-icon"
import { FlashSuccessMark } from "@app/components/success-animation"
import { SuccessTitle } from "@app/components/success-animation/success-title"
import { Text, makeStyles } from "@rneui/themed"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  errs: { message: string }[]
  status: string
}

export const PaymentStatusIndicator: React.FC<Props> = ({ errs, status }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  const { LL } = useI18nContext()
  if (status === "success") {
    return (
      <Surface
        look={sg.list.surface}
        contentStyle={styles.panel}
        testID="payment-status-success"
      >
        <FlashSuccessMark size={128} />
        <SuccessTitle accessibilityRole="alert" fontSize={26}>
          {LL.SendBitcoinScreen.success()}
        </SuccessTitle>
      </Surface>
    )
  }

  if (status === "error") {
    return (
      <Surface
        look={sg.list.surface}
        contentStyle={styles.panel}
        testID="payment-status-error"
      >
        <GaloyIcon name={"payment-error"} size={128} />
        {errs.map(({ message }, item) => (
          <Text
            type={"p1"}
            key={`error-${item}`}
            style={styles.errorText}
            accessibilityRole="alert"
          >
            {message}
          </Text>
        ))}
      </Surface>
    )
  }

  if (status === "pending") {
    return (
      <Surface
        look={sg.list.surface}
        contentStyle={styles.panel}
        testID="payment-status-pending"
      >
        <GaloyIcon name={"payment-pending"} size={128} />
        <Text type={"p1"} style={styles.pendingText} accessibilityLiveRegion="polite">
          {LL.SendBitcoinScreen.notConfirmed()}
        </Text>
      </Surface>
    )
  }

  return <></>
}

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  panel: {
    alignItems: "center",
    gap: sg.space.md,
    paddingVertical: sg.space.xl,
    paddingHorizontal: sg.space.page,
  },

  errorText: {
    color: colors.error,
    fontFamily: sg.font.medium,
    fontSize: sg.type.button.size,
    textAlign: "center",
  },

  pendingText: {
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.button.size,
    textAlign: "center",
  },

  successText: {
    color: sg.color.text,
    fontFamily: sg.font.semibold,
    fontSize: sg.type.button.size,
    textAlign: "center",
  },
}))
