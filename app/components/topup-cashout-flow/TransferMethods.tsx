import React from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { SgIcon, SgIconName } from "@app/components/style-guide/sg-icon"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export type TransferMethod = {
  id: string
  icon: SgIconName
  title: string
  // A short line under the title, such as the state of an ID check.
  note?: string
  onPress: () => void
}

type Props = {
  title: string
  options: TransferMethod[]
}

export default function TransferMethods({ title, options }: Props) {
  const sg = useStyleGuide()

  if (!options.length) {
    return null
  }

  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[
          styles.heading,
          {
            color: sg.color.text,
            fontSize: sg.type.label.size,
            fontFamily: sg.font.semibold,
            marginBottom: sg.space.sm,
          },
        ]}
      >
        {title}
      </Text>
      <Surface
        look={sg.list.surface}
        style={styles.surface}
        contentStyle={styles.surfaceContent}
      >
        {options.map((option, index) => {
          const isLast = index === options.length - 1
          const accessibilityLabel = option.note
            ? `${option.title}, ${option.note}`
            : option.title

          return (
            <Pressable
              key={option.id}
              onPress={option.onPress}
              accessibilityRole="button"
              accessibilityLabel={accessibilityLabel}
              testID={`transfer-method-${option.id}`}
              style={({ pressed }) => [
                styles.row,
                {
                  minHeight: sg.size.rowHeight,
                  paddingHorizontal: sg.space.xl,
                  paddingVertical: sg.space.sm,
                  opacity: pressed ? sg.disabledOpacity : 1,
                },
                !isLast && {
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: sg.color.divider,
                },
              ]}
            >
              <View
                style={[
                  styles.avatar,
                  {
                    width: sg.size.rowAvatar,
                    height: sg.size.rowAvatar,
                    borderRadius: sg.size.rowAvatar / 2,
                    backgroundColor: sg.row.avatarFill,
                    marginRight: sg.space.sm,
                  },
                ]}
              >
                <SgIcon
                  name={option.icon}
                  look={sg.row.glyph}
                  size={sg.size.icon.header}
                />
              </View>
              <View style={styles.labelWrap}>
                <Text
                  style={[
                    styles.label,
                    {
                      color: sg.color.text,
                      fontSize: sg.type.rowTitle.size,
                      fontFamily: sg.font.medium,
                    },
                  ]}
                >
                  {option.title}
                </Text>
                {option.note ? (
                  <Text
                    style={[
                      styles.note,
                      {
                        color: sg.color.textMuted,
                        fontSize: sg.type.caption.size,
                        fontFamily: sg.font.regular,
                        marginTop: sg.space.xs,
                      },
                    ]}
                  >
                    {option.note}
                  </Text>
                ) : null}
              </View>
              <View style={{ marginLeft: sg.space.sm }}>
                <SgIcon name="chevron" look={sg.row.glyph} size={sg.size.icon.seeAll} />
              </View>
            </Pressable>
          )
        })}
      </Surface>
    </View>
  )
}

const styles = StyleSheet.create({
  section: {
    width: "100%",
  },
  heading: {
    includeFontPadding: false,
  },
  surface: {
    width: "100%",
  },
  surfaceContent: {
    padding: 0,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
  },
  avatar: {
    alignItems: "center",
    justifyContent: "center",
  },
  labelWrap: {
    flex: 1,
    flexShrink: 1,
  },
  label: {
    includeFontPadding: false,
  },
  note: {
    includeFontPadding: false,
  },
})
