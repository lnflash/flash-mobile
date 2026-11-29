import React from "react"
import { makeStyles, Text } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// utils
import { testProps } from "@app/utils/testProps"

type Props = {
  defaultDescription: string
  domain: string
}

const DetailDescription: React.FC<Props> = ({ defaultDescription, domain }) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  return (
    <>
      {defaultDescription && (
        <Text {...testProps("description")} style={styles.title}>
          {defaultDescription}
        </Text>
      )}
      <Text style={styles.caption}>
        {LL.RedeemBitcoinScreen.amountToRedeemFrom({ domain })}
      </Text>
    </>
  )
}

export default DetailDescription

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  title: {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.button.size,
    color: sg.color.text,
    textAlign: "center",
    marginBottom: sg.space.xs,
  },
  caption: {
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
    color: sg.color.textMuted,
    textAlign: "center",
  },
}))
