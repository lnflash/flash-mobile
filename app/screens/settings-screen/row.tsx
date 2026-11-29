import { useState } from "react"
import { ActivityIndicator, Pressable, View } from "react-native"

import { testProps } from "@app/utils/testProps"
import { makeStyles, Icon, Text, Skeleton } from "@rneui/themed"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  title: string
  subtitle?: string
  subtitleShorter?: boolean
  leftIcon: string
  rightIcon?: string | null | React.ReactElement
  extraComponentBesideTitle?: React.ReactElement
  action: (() => void | Promise<void>) | null
  rightIconAction?: () => void | Promise<void>
  loading?: boolean
  spinner?: boolean
  shorter?: boolean
}

export const SettingsRow: React.FC<Props> = ({
  title,
  subtitle,
  subtitleShorter,
  leftIcon,
  rightIcon = "",
  action,
  rightIconAction = action,
  extraComponentBesideTitle = <></>,
  loading,
  spinner,
  shorter,
}) => {
  const [hovering, setHovering] = useState(false)
  const styles = useStyles({ hovering, shorter })
  const sg = useStyleGuide()

  if (loading) return <Skeleton style={styles.container} animation="pulse" />
  if (spinner)
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator color={sg.color.accent} />
      </View>
    )

  const RightIcon =
    rightIcon !== null &&
    (typeof rightIcon === "string" ? (
      <Icon
        name={rightIcon ? rightIcon : "chevron-forward"}
        type="ionicon"
        size={sg.size.icon.row}
        color={sg.color.textMuted}
      />
    ) : (
      rightIcon
    ))

  return (
    <Pressable
      onPressIn={action ? () => setHovering(true) : () => {}}
      onPressOut={action ? () => setHovering(false) : () => {}}
      onPress={action ? action : undefined}
      accessibilityRole={action ? "button" : undefined}
      accessibilityState={{ disabled: !action }}
      {...testProps(title)}
    >
      <View style={[styles.container, styles.spacing]}>
        <View style={styles.internalContainer}>
          <Icon
            name={leftIcon}
            type="ionicon"
            size={sg.size.icon.row}
            color={sg.row.glyph.color}
          />
          <View style={styles.labels}>
            <View style={styles.sidetoside}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.title}>{extraComponentBesideTitle}</Text>
            </View>
            {subtitle && (
              <Text
                style={subtitleShorter ? styles.subtitleShorter : styles.subtitle}
                ellipsizeMode="tail"
                numberOfLines={1}
              >
                {subtitle}
              </Text>
            )}
          </View>
        </View>
        <Pressable
          onPress={rightIconAction ? rightIconAction : undefined}
          {...testProps(title + "-right")}
        >
          <View style={styles.rightActionTouchArea}>{RightIcon}</View>
        </Pressable>
      </View>
    </Pressable>
  )
}

const useStyles = makeStyles(
  ({ mode }, { hovering, shorter }: { hovering: boolean; shorter?: boolean }) => {
    const sg = styleGuideFor(mode)

    return {
      container: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        columnGap: sg.space.xl,
        backgroundColor: hovering ? sg.row.avatarFill : undefined,
        minHeight: shorter ? sg.size.listHeaderHeight : sg.size.rowHeight,
      },
      spacing: {
        paddingLeft: sg.space.lg,
        paddingRight: sg.space.sm,
      },
      center: {
        justifyContent: "space-around",
      },
      rightActionTouchArea: {
        width: sg.size.headerButton,
        height: sg.size.headerButton,
        alignItems: "center",
        justifyContent: "center",
      },
      sidetoside: {
        flexDirection: "row",
        alignItems: "center",
        columnGap: sg.space.xs,
      },
      internalContainer: {
        flex: 2,
        flexDirection: "row",
        alignItems: "center",
        columnGap: sg.space.md,
        paddingRight: sg.space.xl,
      },
      labels: {
        flex: 1,
      },
      title: {
        fontFamily: sg.font.medium,
        fontSize: sg.type.rowTitle.size,
        lineHeight: sg.type.rowTitle.lineHeight,
        color: sg.color.text,
      },
      subtitle: {
        fontFamily: sg.font.regular,
        fontSize: sg.type.rowTitle.size,
        lineHeight: sg.type.rowTitle.lineHeight,
        color: sg.color.textMuted,
      },
      subtitleShorter: {
        fontFamily: sg.font.regular,
        fontSize: sg.type.caption.size,
        lineHeight: sg.type.caption.lineHeight,
        color: sg.color.textMuted,
      },
    }
  },
)
