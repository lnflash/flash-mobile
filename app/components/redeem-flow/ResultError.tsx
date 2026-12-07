import React from "react"
import { View } from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"

type Props = {
  err: string
}

const ResultError: React.FC<Props> = ({ err }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  if (!!err) {
    return (
      <View style={styles.container} accessibilityRole="alert">
        <Surface
          look={sg.list.surface}
          style={styles.surface}
          contentStyle={styles.content}
        >
          <SgIcon look={sg.row.glyph} name="close" size={sg.size.icon.header} />
          <Text style={styles.errorText} selectable>
            {err}
          </Text>
        </Surface>
      </View>
    )
  } else {
    return null
  }
}

export default ResultError

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  container: {
    justifyContent: "center",
    alignItems: "center",
    marginTop: sg.space.lg,
    marginHorizontal: sg.space.page,
  },
  surface: {
    alignSelf: "stretch",
  },
  content: {
    alignItems: "center",
    gap: sg.space.sm,
    padding: sg.space.lg,
  },
  errorText: {
    color: colors.error,
    textAlign: "center",
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
  },
}))
