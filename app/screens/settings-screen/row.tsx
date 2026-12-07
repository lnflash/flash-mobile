import { ActivityIndicator, Pressable, View } from "react-native"
import { makeStyles, Skeleton, Text } from "@rneui/themed"
import { SgIcon, SgIconName } from "@app/components/style-guide/sg-icon"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  title: string
  subtitle?: string
  subtitleShorter?: boolean
  leftIcon: SgIconName
  rightIcon?: SgIconName | null | React.ReactElement
  action: (() => void | Promise<void>) | null
  loading?: boolean
  spinner?: boolean
  shorter?: boolean
}

export const SettingsRow: React.FC<Props> = ({
  title,
  subtitle,
  subtitleShorter,
  leftIcon,
  rightIcon = "chevron",
  action,
  loading,
  spinner,
  shorter,
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const rowSize = shorter ? styles.short : styles.regular

  if (loading) return <Skeleton style={rowSize} animation="pulse" />
  if (spinner) {
    return (
      <View
        style={[rowSize, styles.center]}
        accessible
        accessibilityLabel={title}
        accessibilityState={{ busy: true }}
      >
        <ActivityIndicator color={sg.row.glyph.color} />
      </View>
    )
  }

  const trailingControl = rightIcon && typeof rightIcon !== "string" ? rightIcon : null
  const body = (
    <>
      <SgIcon name={leftIcon} size={sg.size.icon.row} look={sg.row.glyph} />
      <View style={styles.labels}>
        <Text style={styles.title}>{title}</Text>
        {Boolean(subtitle) && (
          <Text
            style={[styles.subtitle, subtitleShorter && styles.small]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        )}
      </View>
      {action && typeof rightIcon === "string" && (
        <SgIcon name={rightIcon} size={sg.size.icon.row} look={sg.row.glyph} />
      )}
    </>
  )

  const label = {
    testID: title,
    accessibilityLabel: title,
    accessibilityValue: subtitle ? { text: subtitle } : undefined,
  }

  return (
    <View style={styles.row}>
      {action ? (
        <Pressable
          {...label}
          accessible
          accessibilityRole="button"
          onPress={action}
          style={({ pressed }) => [styles.body, rowSize, pressed && styles.pressed]}
        >
          {body}
        </Pressable>
      ) : (
        <View {...label} accessible style={[styles.body, rowSize]}>
          {body}
        </View>
      )}
      {trailingControl && <View style={styles.trailing}>{trailingControl}</View>}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)
  return {
    row: { flexDirection: "row", alignItems: "center" },
    body: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      columnGap: sg.space.lg,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.sm,
    },
    labels: { flex: 1, rowGap: sg.space.xs },
    regular: { minHeight: sg.size.rowHeight },
    short: { minHeight: sg.size.listHeaderHeight },
    center: { alignItems: "center", justifyContent: "center" },
    pressed: { backgroundColor: sg.row.avatarFill },
    trailing: {
      justifyContent: "center",
      minHeight: sg.size.headerButton,
      paddingRight: sg.space.lg,
    },
    title: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    subtitle: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      color: sg.color.textMuted,
    },
    small: { fontSize: sg.type.caption.size, lineHeight: sg.type.caption.lineHeight },
  }
})
