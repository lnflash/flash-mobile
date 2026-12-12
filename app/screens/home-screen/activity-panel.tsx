import React from "react"
import {
  LayoutChangeEvent,
  Pressable,
  PressableStateCallbackType,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native"
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"

import { SgIcon, Surface } from "@app/components/style-guide"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { StyleGuide, useStyleGuide } from "@app/rne-theme/style-guide"

const OPEN_MS = 260
const CLOSE_MS = 200
/** The largest text size the bar and the link take, as with the More menu. */
const MAX_FONT_SCALE = 1.4

/** Where the panel may reach when open, in points above its own bottom edge. */
export type ActivityRooms = {
  /** Up to just under the Send / Receive / More row. */
  room?: number
  /** Up to just under the balance line: used only when `room` holds no row. */
  fallbackRoom?: number
}

/** Whether the panel is open, kept by its owner across mounts. */
export type ActivityMemory = { open: boolean }

export type ActivityPanelRow = {
  key: string
  /** Draws the row; `guard` wraps its press so it only acts while the panel is open. */
  render: (guard: (act: () => void) => () => void) => React.ReactNode
}

type Props = ActivityRooms & {
  title: string
  seeAllLabel: string
  onSeeAll: () => void
  rows: ActivityPanelRow[]
  memory: ActivityMemory
  testID?: string
}

/** The panel's fixed parts: the bar, the link to every payment, the bottom edge. */
const chrome = (sg: StyleGuide) => ({
  bar: sg.size.rowHeight,
  link: sg.size.listHeaderHeight,
  pad: sg.space.tight,
})

/**
 * How many rows show when the panel opens: as many whole rows as the room
 * holds below the Send row; on a phone too short for even one, as many as
 * the room up to just under the balance line holds, and never fewer than one.
 */
export function fitActivityRows({
  heights,
  room,
  fallbackRoom,
  fixed,
}: {
  heights: number[]
  room?: number
  fallbackRoom?: number
  /** The bar, the link and the bottom edge together. */
  fixed: number
}): number {
  const fit = (limit?: number) => {
    if (limit === undefined) return heights.length
    let used = 0
    let count = 0
    while (count < heights.length && used + heights[count] <= limit - fixed) {
      used += heights[count]
      count += 1
    }
    return count
  }
  const first = fit(room)
  if (first > 0 || heights.length === 0) return first
  return Math.max(1, fit(fallbackRoom))
}

/**
 * Recent activity as a glass panel docked at the bottom of Home. Closed, it
 * is a slim bar: the clock, the words and a chevron. A tap raises it to show
 * the rows that fit and the way to every payment; a tap on the bar lowers it.
 *
 * The rise is one shared value driving the height, the fade and the chevron
 * on views that stay mounted; no layout animation runs here (ENG-929). The
 * press guards are refs written in the handlers, so a row takes a press only
 * once an open has settled and never from the moment a close is asked for.
 */
export const ActivityPanel: React.FC<Props> = ({
  title,
  seeAllLabel,
  onSeeAll,
  rows,
  memory,
  room,
  fallbackRoom,
  testID,
}) => {
  const sg = useStyleGuide()
  const reduceMotion = useReduceMotion()
  const fixed = chrome(sg)

  const [open, setOpen] = React.useState(memory.open)
  const openRef = React.useRef(memory.open)
  // Rows and the link take a press only while this is set.
  const readyRef = React.useRef(memory.open)
  const progress = useSharedValue(memory.open ? 1 : 0)

  const [measured, setMeasured] = React.useState<Record<string, number>>({})
  const heights = rows.map((row) => measured[row.key] ?? sg.size.rowHeight)
  const shown = fitActivityRows({
    heights,
    room,
    fallbackRoom,
    fixed: fixed.bar + fixed.link + fixed.pad,
  })
  const shownRef = React.useRef(shown)
  shownRef.current = shown
  const rowsHeight = heights.slice(0, shown).reduce((sum, height) => sum + height, 0)
  const openHeight = fixed.bar + rowsHeight + fixed.link + fixed.pad

  const markReady = React.useCallback(() => {
    if (openRef.current) readyRef.current = true
  }, [])

  const toggle = () => {
    const next = !openRef.current
    openRef.current = next
    memory.open = next
    // Closed or on its way: nothing inside takes a press until an open settles.
    readyRef.current = false
    setOpen(next)
    const ms = reduceMotion === false ? (next ? OPEN_MS : CLOSE_MS) : 1
    progress.value = withTiming(
      next ? 1 : 0,
      { duration: ms, easing: next ? Easing.out(Easing.cubic) : Easing.in(Easing.quad) },
      (done) => {
        if (done && next) runOnJS(markReady)()
      },
    )
  }

  const guard = (index: number) => (act: () => void) => (): void => {
    if (!readyRef.current || index >= shownRef.current) return
    act()
  }

  const heightStyle = useAnimatedStyle(
    () => ({ height: fixed.bar + progress.value * (openHeight - fixed.bar) }),
    [progress, openHeight, fixed.bar],
  )
  const fadeStyle = useAnimatedStyle(() => ({ opacity: progress.value }), [progress])
  const chevronStyle = useAnimatedStyle(
    () => ({ transform: [{ rotate: `${-90 + 180 * progress.value}deg` }] }),
    [progress],
  )

  const pressed = ({ pressed: down }: PressableStateCallbackType) =>
    down ? { opacity: sg.firstOpen.pressedOpacity } : null
  const label = {
    fontFamily: sg.font.semibold,
    fontSize: sg.type.label.size,
  }
  const hiddenWhenClosed = {
    importantForAccessibility: open
      ? ("auto" as const)
      : ("no-hide-descendants" as const),
    accessibilityElementsHidden: !open,
  }

  return (
    <Surface look={sg.list.surface} testID={testID}>
      {/* The surface takes this view's height; its own layer rounds the corners. */}
      <Animated.View style={[styles.clip, heightStyle]}>
        <Pressable
          onPress={toggle}
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ expanded: open }}
          testID="home-activity-toggle"
          style={(state) => [
            styles.bar,
            {
              height: fixed.bar,
              gap: sg.space.md,
              paddingLeft: sg.space.xl,
              paddingRight: sg.space.lg,
            },
            pressed(state),
          ]}
        >
          <SgIcon name="clock" size={sg.size.icon.more} look={sg.list.headerIcon} />
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={[label, styles.grow, { color: sg.color.text }]}
          >
            {title}
          </Text>
          <Animated.View style={[styles.center, styles.chevron, chevronStyle]}>
            <SgIcon name="chevron" size={sg.size.icon.seeAll} look={sg.list.headerIcon} />
          </Animated.View>
        </Pressable>
        <Animated.View
          style={[{ paddingLeft: sg.space.xl, paddingRight: sg.space.tight }, fadeStyle]}
          pointerEvents={open ? "box-none" : "none"}
          {...hiddenWhenClosed}
          testID="home-activity-body"
        >
          <View style={[styles.clip, { height: rowsHeight }]}>
            {rows.map((row, index) => {
              const fits = index < shown
              return (
                <View
                  key={row.key}
                  pointerEvents={fits ? "box-none" : "none"}
                  importantForAccessibility={fits ? "auto" : "no-hide-descendants"}
                  accessibilityElementsHidden={!fits}
                  onLayout={(event: LayoutChangeEvent) => {
                    const height = event.nativeEvent.layout.height
                    setMeasured((known) =>
                      known[row.key] === height ? known : { ...known, [row.key]: height },
                    )
                  }}
                >
                  {row.render(guard(index))}
                </View>
              )
            })}
          </View>
          <Pressable
            onPress={guard(0)(onSeeAll)}
            accessibilityRole="button"
            accessibilityLabel={seeAllLabel}
            testID="activity-see-all"
            style={(state) => [
              styles.bar,
              styles.centered,
              {
                height: fixed.link,
                gap: sg.space.xs,
                borderTopColor: sg.color.divider,
              },
              styles.divided,
              pressed(state),
            ]}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={[label, { color: sg.list.seeAll.color }]}
            >
              {seeAllLabel}
            </Text>
            <SgIcon name="chevron" size={sg.size.icon.seeAll} look={sg.list.seeAll} />
          </Pressable>
        </Animated.View>
      </Animated.View>
    </Surface>
  )
}

/**
 * Home's frame: the page scrolls as before, with the balance card and the
 * actions measured so the activity panel knows how far it may rise, and the
 * panel docked over the bottom, just above the tab bar.
 */
export const ActivityFrame: React.FC<{
  hero: React.ReactNode
  actions: React.ReactNode
  children?: React.ReactNode
  activity: (rooms: ActivityRooms) => React.ReactNode
  refreshControl?: React.ComponentProps<typeof ScrollView>["refreshControl"]
}> = ({ hero, actions, children, activity, refreshControl }) => {
  const sg = useStyleGuide()
  const fixed = chrome(sg)
  const [area, setArea] = React.useState<number>()
  const [heroBox, setHeroBox] = React.useState<{ y: number; height: number }>()
  const [actionsBottom, setActionsBottom] = React.useState<number>()
  const dockBottom = sg.space.lg
  const rooms: ActivityRooms =
    area === undefined || heroBox === undefined || actionsBottom === undefined
      ? {}
      : {
          room: area - dockBottom - sg.space.lg - actionsBottom,
          // On a short phone: keep the balance line, at the card's middle, clear.
          fallbackRoom:
            area -
            dockBottom -
            (heroBox.y + heroBox.height / 2 + sg.type.balance.lineHeight),
        }

  return (
    <View
      style={styles.fill}
      onLayout={(event) => setArea(event.nativeEvent.layout.height)}
      testID="home-frame"
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
        contentContainerStyle={{
          paddingHorizontal: sg.space.xl,
          paddingTop: sg.space.sm,
          // The closed bar's place, so nothing ends up under it.
          paddingBottom: fixed.bar + dockBottom + sg.space.lg,
          gap: sg.space.xl,
        }}
      >
        <View
          onLayout={(event) => {
            const { y, height } = event.nativeEvent.layout
            setHeroBox({ y, height })
          }}
        >
          {hero}
        </View>
        <View
          onLayout={(event) => {
            const { y, height } = event.nativeEvent.layout
            setActionsBottom(y + height)
          }}
        >
          {actions}
        </View>
        {children}
      </ScrollView>
      <View
        pointerEvents="box-none"
        style={[
          styles.dock,
          { left: sg.space.xl, right: sg.space.xl, bottom: dockBottom },
        ]}
      >
        {activity(rooms)}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center" },
  centered: { justifyContent: "center" },
  center: { alignItems: "center", justifyContent: "center" },
  chevron: { width: 24, height: 24 },
  clip: { overflow: "hidden" },
  divided: { borderTopWidth: 1 },
  dock: { position: "absolute" },
})
