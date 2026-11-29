import React from "react"
import { View } from "react-native"
import { makeStyles } from "@rneui/themed"
import { GaloyIcon } from "../atomic/galoy-icon"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// utils
import { testProps } from "@app/utils/testProps"

type Props = {
  success: boolean
}

const ResultSuccess: React.FC<Props> = ({ success }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  if (success) {
    return (
      <View style={styles.container}>
        <Surface look={sg.list.surface} contentStyle={styles.surfaceContent}>
          <View {...testProps("Success Icon")} style={styles.icon}>
            <GaloyIcon name={"payment-success"} size={128} />
          </View>
        </Surface>
      </View>
    )
  } else {
    return null
  }
}

export default ResultSuccess

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  container: {
    justifyContent: "center",
    alignItems: "center",
    marginTop: sg.space.lg,
    marginHorizontal: sg.space.page,
  },
  surfaceContent: {
    alignItems: "center",
    justifyContent: "center",
    padding: sg.space.xl,
  },
  icon: {
    justifyContent: "center",
    alignItems: "center",
  },
}))
