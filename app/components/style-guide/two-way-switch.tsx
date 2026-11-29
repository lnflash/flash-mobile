import React from "react"
import { Pressable, StyleSheet, View } from "react-native"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { Surface } from "./surface"

export type SwitchOption<K extends string> = {
  key: K
  /** What a screen reader says for the option: the option shows only a symbol. */
  label: string
  /** The option's symbol, drawn larger while it is chosen. */
  renderIcon: (selected: boolean) => React.ReactNode
  testID?: string
}

type Props<K extends string> = {
  /** Two options, or one when there is nothing to switch to yet. */
  options: SwitchOption<K>[]
  value: K
  onChange: (key: K) => void
  /** Names the whole switch for screen readers. */
  accessibilityLabel: string
}

/**
 * The two-way switch: two symbols on a sunken track, the chosen one raised
 * on a lit thumb.
 */
export function TwoWaySwitch<K extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: Props<K>) {
  const sg = useStyleGuide()
  const thumb = {
    width: sg.size.switchThumbWidth,
    height: sg.size.switchThumbHeight,
  }
  return (
    <Surface
      look={sg.switchTrack}
      contentStyle={[styles.row, { padding: sg.size.switchPadding }]}
    >
      <View
        accessibilityRole="tablist"
        accessibilityLabel={accessibilityLabel}
        style={styles.row}
      >
        {options.map((option) => {
          const selected = option.key === value
          return (
            <Pressable
              key={option.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={option.label}
              testID={option.testID}
              onPress={() => onChange(option.key)}
            >
              {selected ? (
                <Surface look={sg.switchThumb} style={thumb} contentStyle={styles.center}>
                  {option.renderIcon(true)}
                </Surface>
              ) : (
                <View style={[thumb, styles.center, { opacity: sg.idleCoinOpacity }]}>
                  {option.renderIcon(false)}
                </View>
              )}
            </Pressable>
          )
        })}
      </View>
    </Surface>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
})
