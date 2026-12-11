import React from "react"
import {
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native"
import ReactNativeModal from "react-native-modal"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { getApolloContext } from "@apollo/client"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { ActionArtwork } from "@app/components/style-guide/action-artwork"
import { RoundButton, SgIconName, Surface } from "@app/components/style-guide"
import { useVisaCardEnabled } from "@app/hooks/use-visa-card-enabled"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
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

/**
 * The Visa card tile, on only when all three switches agree. Kept in its own
 * component so a host without an Apollo client (the More sheet's own unit
 * tests) does not mount a query at all.
 */
const VisaCardTile: React.FC<{ width: number; onClose: () => void }> = ({
  width,
  onClose,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const enabled = useVisaCardEnabled()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()

  if (!enabled) return null

  const open = () => {
    onClose()
    navigation.navigate("VisaCard")
  }

  return (
    <View style={[styles.row, { gap: sg.space.xs }]}>
      <Pressable
        onPress={open}
        accessible={false}
        style={[styles.item, { gap: sg.space.sm, width }]}
      >
        <RoundButton
          size="action"
          icon="contactlessCard"
          accessibilityLabel={LL.VisaCard.title()}
          onPress={open}
          testID="home-more-visa-card"
        >
          <ActionArtwork name="contactlessCard" size={32} />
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
          {LL.VisaCard.title()}
        </Text>
      </Pressable>
    </View>
  )
}

/** The sheet More opens: a symbol and a short name for each thing it holds. */
export const MoreSheet: React.FC<Props> = ({ isVisible, onClose, items, onHidden }) => {
  const sg = useStyleGuide()
  const reduceMotion = useReduceMotion()
  const apolloClient = React.useContext(getApolloContext()).client
  const { bottom } = useSafeAreaInsets()
  const { width, fontScale } = useWindowDimensions()
  const { LL } = useI18nContext()
  const available = Math.max(1, width - sg.space.xl * 2)
  const gap = sg.space.xs
  const minimumCell = Math.max(sg.size.actionHeight, 52 * fontScale)
  const capacity = Math.floor((available + gap) / (minimumCell + gap))
  const lengths = moreRowLengths(items.length, capacity)
  const columns = lengths[0] ?? 1
  const cellWidth = Math.min(
    Math.max(sg.size.moreItemWidth, minimumCell),
    (available - (columns - 1) * gap) / columns,
  )

  // Only claim a downward drag. An ordinary tap belongs to its action.
  const swipeDown = React.useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > 12 && dy > Math.abs(dx),
        onPanResponderRelease: (_, { dx, dy }) => {
          if (dy > 60 && dy > Math.abs(dx)) onClose()
        },
      }),
    [onClose],
  )
  const content = (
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
      {apolloClient ? <VisaCardTile width={cellWidth} onClose={onClose} /> : null}
    </Surface>
  )

  if (Platform.OS === "ios") {
    // Present the already-laid-out content and its backdrop in one native transition.
    return (
      <Modal
        transparent
        presentationStyle="overFullScreen"
        animationType={reduceMotion === false ? "fade" : "none"}
        visible={isVisible}
        onRequestClose={onClose}
        onDismiss={onHidden}
        testID="home-more-sheet"
      >
        <View
          style={[styles.iosOverlay, { backgroundColor: sg.sheet.scrim }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel={LL.common.close()}
            onPress={onClose}
            testID="home-more-dismiss"
          />
          <View {...swipeDown.panHandlers}>{content}</View>
        </View>
      </Modal>
    )
  }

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
      {content}
    </ReactNativeModal>
  )
}

const styles = StyleSheet.create({
  iosOverlay: { flex: 1, justifyContent: "flex-end" },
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
