import React from "react"
import { Pressable, StyleSheet, Text } from "react-native"
import ReactNativeModal from "react-native-modal"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { RoundButton, SgIconName, Surface } from "@app/components/style-guide"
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

/** The sheet More opens: a symbol and a short name for each thing it holds. */
export const MoreSheet: React.FC<Props> = ({ isVisible, onClose, items, onHidden }) => {
  const sg = useStyleGuide()
  const { bottom } = useSafeAreaInsets()
  return (
    <ReactNativeModal
      isVisible={isVisible}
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
      <Surface
        look={sg.sheet.surface}
        contentStyle={[
          styles.grid,
          {
            paddingHorizontal: sg.space.xl,
            paddingTop: sg.space.page,
            paddingBottom: bottom + sg.space.page,
            gap: sg.space.xl,
          },
        ]}
      >
        {items.map((item) => (
          <Pressable
            key={item.key}
            onPress={item.onPress}
            accessible={false}
            style={[styles.item, { gap: sg.space.sm, width: sg.size.moreItemWidth }]}
          >
            <RoundButton
              size="action"
              icon={item.icon}
              accessibilityLabel={item.label}
              onPress={item.onPress}
              testID={`home-more-${item.key}`}
            />
            <Text
              numberOfLines={2}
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
      </Surface>
    </ReactNativeModal>
  )
}

const styles = StyleSheet.create({
  modal: {
    justifyContent: "flex-end",
    margin: 0,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
  },
  item: {
    alignItems: "center",
  },
  label: {
    textAlign: "center",
  },
})
