import { testProps } from "@app/utils/testProps"
import { Skeleton, Text, makeStyles } from "@rneui/themed"
import { Pressable } from "react-native"

import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  title: string
  onPress: () => void
  variant: "warning" | "danger"
  loading?: boolean
}

/**
 * A settings row. The calling screen places it on a legible list surface;
 * its destructive variant keeps the guide's red, the warning variant the
 * accent.
 */
export const SettingsButton: React.FC<Props> = ({ title, onPress, variant, loading }) => {
  const styles = useStyles(variant)
  const sg = useStyleGuide()

  if (loading) return <Skeleton style={styles.skeleton} />

  return (
    <Pressable
      {...testProps(title)}
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && { opacity: sg.disabledOpacity }]}
    >
      <Text style={styles.titleStyle}>{title}</Text>
    </Pressable>
  )
}

const useStyles = makeStyles(({ mode }, variant: "warning" | "danger") => {
  const sg = styleGuideFor(mode)

  return {
    row: {
      minHeight: sg.size.rowHeight,
      justifyContent: "center",
      paddingHorizontal: sg.space.xl,
    },
    titleStyle: {
      color: variant === "danger" ? sg.nameCard.danger : sg.color.accentText,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.button.size,
    },
    skeleton: {
      width: "100%",
      height: sg.size.rowHeight,
      borderRadius: sg.list.surface.radius,
    },
  }
})
