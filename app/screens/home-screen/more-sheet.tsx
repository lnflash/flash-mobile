import React from "react"
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native"
import ReactNativeModal from "react-native-modal"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { ActionArtwork } from "@app/components/style-guide/action-artwork"
import { RoundButton, SgIconName, Surface } from "@app/components/style-guide"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useStyleGuide } from "@app/rne-theme/style-guide"

export type MoreItem = {
  key: string
  icon: SgIconName
  label: string
  onPress: () => void
}

type Props = {
  isVisible: boolean
  onClose: () => void
  items: MoreItem[]
  /** Called once the sheet has finished hiding. */
  onHidden?: () => void
}

// Keep every row within one item of its neighbours, even at larger text sizes.
export function moreRowLengths(count: number, capacity: number): number[] {
  if (!count) return []
  const rows = Math.ceil(count / Math.max(1, capacity))
  return Array.from(
    { length: rows },
    (_, i) => Math.floor(count / rows) + (i < count % rows ? 1 : 0),
  )
}

/** The sheet More opens: a symbol and a short name for each thing it holds. */
export const MoreSheet: React.FC<Props> = ({ isVisible, onClose, items, onHidden }) => {
  const sg = useStyleGuide()
  const reduceMotion = useReduceMotion()
  const { bottom } = useSafeAreaInsets()
  const { width, fontScale } = useWindowDimensions()
  const [measuredWidth, setMeasuredWidth] = React.useState(0)
  const available = Math.max(1, (measuredWidth || width) - sg.space.xl * 2)
  const gap = sg.space.xs
  const minimumCell = Math.max(sg.size.actionHeight, 52 * fontScale)
  const capacity = Math.floor((available + gap) / (minimumCell + gap))
  const lengths = moreRowLengths(items.length, capacity)
  const columns = lengths[0] ?? 1
  const cellWidth = Math.min(
    Math.max(sg.size.moreItemWidth, minimumCell),
    (available - (columns - 1) * gap) / columns,
  )

  return (
    <ReactNativeModal
      isVisible={isVisible}
      animationInTiming={reduceMotion === false ? 300 : 1}
      animationOutTiming={reduceMotion === false ? 300 : 1}
      backdropTransitionInTiming={reduceMotion === false ? 300 : 1}
      backdropTransitionOutTiming={reduceMotion === false ? 300 : 1}
      onBackdropPress={onClose}
      onBackButtonPress={onClose}
      onModalHide={onHidden}
      onSwipeComplete={onClose}
      swipeDirection="down"
      backdropColor={sg.sheet.scrim}
      backdropOpacity={1}
      style={styles.modal}
      testID="home-more-sheet"
    >
      <View onLayout={({ nativeEvent }) => setMeasuredWidth(nativeEvent.layout.width)}>
        <Surface
          look={sg.sheet.surface}
          contentStyle={[
            {
              paddingHorizontal: sg.space.xl,
              paddingTop: sg.space.page,
              paddingBottom: bottom + sg.space.page,
              gap: sg.space.xl,
            },
          ]}
        >
          {lengths.map((length, row) => {
            const start = lengths.slice(0, row).reduce((sum, n) => sum + n, 0)
            return (
              <View key={row} style={[styles.row, { gap }]}>
                {items.slice(start, start + length).map((item) => (
                  <Pressable
                    key={item.key}
                    onPress={item.onPress}
                    accessible={false}
                    style={[styles.item, { gap: sg.space.sm, width: cellWidth }]}
                  >
                    <RoundButton
                      size="action"
                      icon={item.icon}
                      accessibilityLabel={item.label}
                      onPress={item.onPress}
                      testID={`home-more-${item.key}`}
                    >
                      <ActionArtwork name={item.icon} size={32} />
                    </RoundButton>
                    <Text
                      style={[
                        styles.label,
                        {
                          color: sg.color.text,
                          fontFamily: sg.font.medium,
                          fontSize: sg.type.caption.size,
                          lineHeight: sg.type.caption.lineHeight,
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )
          })}
        </Surface>
      </View>
    </ReactNativeModal>
  )
}

const styles = StyleSheet.create({
  modal: {
    justifyContent: "flex-end",
    margin: 0,
  },
  row: {
    flexDirection: "row",
    justifyContent: "center",
  },
  item: {
    alignItems: "center",
  },
  label: {
    textAlign: "center",
  },
})
