import { makeStyles } from "@rneui/themed"
import * as React from "react"
import { PriceHistory } from "../../components/price-history"
import { Screen } from "../../components/screen"
import { useStyleGuide } from "@app/rne-theme/style-guide"

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  screen: {
    flexGrow: 1,
    paddingHorizontal: sg.space.page,
    paddingTop: sg.space.lg,
    paddingBottom: sg.space.xxl,
  },
}))

export const PriceHistoryScreen: React.FC = () => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  return (
    <Screen preset="scroll" backgroundColor={sg.color.page} style={styles.screen}>
      <PriceHistory />
    </Screen>
  )
}
