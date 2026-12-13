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
  SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated"

import { SgIcon, Surface } from "@app/components/style-guide"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { StyleGuide, useStyleGuide } from "@app/rne-theme/style-guide"

import { ActivityMemory } from "./activity-memory"

export type { ActivityMemory } from "./activity-memory"

const OPEN_MS = 260
const CLOSE_MS = 200
/** The largest text size the bar and the link take, as with the More menu. */
const MAX_FONT_SCALE = 1.4

/** What Home's frame hands the panel docked in it. */
export type ActivityDock = {
  /** How far the open panel may reach above its own bottom edge: up to just under the Send / Receive / More row. */
  room?: number
  /** The frame's rise, 0 closed to 1 open: the panel drives it, the page below the actions fades with it. */
  progress?: SharedValue<number>
  /** Called from the panel's own handler, the moment an open or a close is asked for. */
  onOpenChange?: (open: boolean) => void
  /** Whether a panel is drawn at all. */
  onShown?: (shown: boolean) => void
}

export type ActivityPanelRow = {
  key: string
  /** Draws the row; `guard` wraps its press so it only acts while the panel is open. */
  render: (guard: (act: () => void) => () => void) => React.ReactNode
}

type Props = ActivityDock & {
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
 * below the Send row holds, possibly none. Every row while the room is unknown.
 */
export function fitActivityRows({
  heights,
  room,
  fixed,
}: {
  heights: number[]
  room?: number
  /** The bar, the link and the bottom edge together. */
  fixed: number
}): number {
  if (room === undefined) return heights.length
  let used = 0
  let count = 0
  while (count < heights.length && used + heights[count] <= room - fixed) {
    used += heights[count]
    count += 1
  }
  return count
}

/**
 * Recent activity as a glass panel docked at the bottom of Home. Closed, it
 * is a slim bar: the clock, the words and a chevron. A tap raises it to show
 * the rows that fit and the way to every payment; a tap on the bar lowers it.
 * When not one row fits below the Send row, the bar never opens: it is a link
 * to every payment, its chevron pointing right.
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
  progress: frameProgress,
  onOpenChange,
  onShown,
  testID,
}) => {
  const sg = useStyleGuide()
  const reduceMotion = useReduceMotion()
  const fixed = chrome(sg)

  const [open, setOpen] = React.useState(memory.open)
  const openRef = React.useRef(memory.open)
  // Rows and the link take a press only while this is set.
  const readyRef = React.useRef(memory.open)
  const ownProgress = useSharedValue(memory.open ? 1 : 0)
  const progress = frameProgress ?? ownProgress
  const progressRef = React.useRef(progress)
  progressRef.current = progress
  const openChangeRef = React.useRef(onOpenChange)
  openChangeRef.current = onOpenChange
  const shownChangeRef = React.useRef(onShown)
  shownChangeRef.current = onShown

  const [measured, setMeasured] = React.useState<Record<string, number>>({})
  const heights = rows.map((row) => measured[row.key] ?? sg.size.rowHeight)
  const shown = fitActivityRows({
    heights,
    room,
    fixed: fixed.bar + fixed.link + fixed.pad,
  })
  const shownRef = React.useRef(shown)
  shownRef.current = shown
  const rowsHeight = heights.slice(0, shown).reduce((sum, height) => sum + height, 0)
  const openHeight = fixed.bar + rowsHeight + fixed.link + fixed.pad

  // False from the moment a move is asked for until its motion ends.
  const [settled, setSettled] = React.useState(true)

  // Fault (ENG-936): after a close, the bar sometimes rested too tall (11 of
  // 160 closes on a Samsung Galaxy A16). Each motion's end callback marks the
  // motion settled, which forces one more React render and commit after every
  // motion. On the device that left 0 stuck in 160 closes (plain 0 of 80, after
  // "See all activity" 0 of 50, fast taps 0 of 30).
  // The mechanism is empirical. The plain resting height below is likely
  // shadowed by Reanimated's props filter (3.18.2 PropsFilter.tsx replaces the
  // animated style with its first-render value, height included), so do not
  // rely on it reaching the screen. The proof is the device count.
  // Do not remove the settle render without re-running the count
  // (height_rate.py, ENG-936).
  const markSettled = React.useCallback(() => {
    if (openRef.current) readyRef.current = true
    setSettled(true)
  }, [])

  // No room for one row: the bar is a link, and an open panel closes.
  const linkOnly = shown === 0

  const move = (next: boolean) => {
    openRef.current = next
    memory.open = next
    // Closed or on its way: nothing inside takes a press until an open settles.
    readyRef.current = false
    openChangeRef.current?.(next)
    setOpen(next)
    setSettled(false)
    const ms = reduceMotion === false ? (next ? OPEN_MS : CLOSE_MS) : 1
    progress.value = withTiming(
      next ? 1 : 0,
      { duration: ms, easing: next ? Easing.out(Easing.cubic) : Easing.in(Easing.quad) },
      (done) => {
        if (done) runOnJS(markSettled)()
      },
    )
  }

  const pressBar = () => {
    if (shownRef.current === 0) {
      onSeeAll()
      return
    }
    move(!openRef.current)
  }

  React.useEffect(() => {
    if (linkOnly && openRef.current) move(false)
    // Only losing the room for every row closes the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkOnly])

  React.useEffect(() => {
    shownChangeRef.current?.(true)
    return () => shownChangeRef.current?.(false)
  }, [])

  // What is drawn always matches what is remembered: on mount (the frame's
  // rise may have outlived an earlier panel) and whenever the remembered
  // state is reset from outside, such as on sign out.
  React.useEffect(() => {
    const sync = () => {
      const remembered = memory.open
      openRef.current = remembered
      readyRef.current = remembered
      openChangeRef.current?.(remembered)
      setOpen(remembered)
      setSettled(true)
      progressRef.current.value = remembered ? 1 : 0
    }
    sync()
    memory.listeners?.add(sync)
    return () => {
      memory.listeners?.delete(sync)
    }
    // Only a new memory re-subscribes; the rise is read through its ref.
  }, [memory])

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
    () => ({
      transform: [{ rotate: linkOnly ? "0deg" : `${-90 + 180 * progress.value}deg` }],
    }),
    [progress, linkOnly],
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
      <Animated.View
        style={[
          styles.clip,
          settled ? { height: open ? openHeight : fixed.bar } : null,
          heightStyle,
        ]}
        testID={testID ? `${testID}-clip` : undefined}
      >
        <Pressable
          onPress={pressBar}
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={linkOnly ? undefined : { expanded: open }}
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
 * Home's frame: the page scrolls as before, with the actions measured so the
 * activity panel never rises above them, and the panel docked over the
 * bottom, just above the tab bar. While the panel is open, what sits below
 * the actions (the prompt, the banners) fades out with the same shared value
 * and takes no touch; it comes back as the panel closes.
 */
export const ActivityFrame: React.FC<{
  hero: React.ReactNode
  actions: React.ReactNode
  /** What sits below the actions. */
  children?: React.ReactNode
  memory: ActivityMemory
  activity: (dock: ActivityDock) => React.ReactNode
  refreshControl?: React.ComponentProps<typeof ScrollView>["refreshControl"]
}> = ({ hero, actions, children, memory, activity, refreshControl }) => {
  const sg = useStyleGuide()
  const fixed = chrome(sg)
  const [area, setArea] = React.useState<number>()
  const [actionsBottom, setActionsBottom] = React.useState<number>()
  // The closed bar never covers the actions: on a short page the gap under
  // the bar shrinks first (12 to 4), then the gap above it (12 to 0).
  const space =
    area === undefined || actionsBottom === undefined ? undefined : area - actionsBottom
  const tight = space !== undefined && space < fixed.bar + 2 * sg.space.lg
  const dockBottom =
    space !== undefined && tight
      ? Math.max(sg.space.xs, space - fixed.bar - sg.space.lg)
      : sg.space.lg
  const gapAbove =
    space !== undefined && tight
      ? Math.max(0, Math.min(sg.space.lg, space - fixed.bar - dockBottom))
      : sg.space.lg
  const room = space === undefined ? undefined : space - dockBottom - gapAbove

  const progress = useSharedValue(memory.open ? 1 : 0)
  // Whether a panel is drawn; the page below fades only under a drawn one.
  const shownValue = useSharedValue(0)
  const [shown, setShown] = React.useState(false)
  const [open, setOpen] = React.useState(memory.open)
  // Written in the panel's handler: from the moment an open is asked for,
  // the page below the actions takes no touch.
  const openRef = React.useRef(memory.open)
  const shownRef = React.useRef(false)
  const onOpenChange = React.useCallback((next: boolean) => {
    openRef.current = next
    setOpen(next)
  }, [])
  const onShown = React.useCallback(
    (next: boolean) => {
      shownRef.current = next
      shownValue.value = next ? 1 : 0
      setShown(next)
    },
    [shownValue],
  )
  const faded = open && shown
  const belowStyle = useAnimatedStyle(
    () => ({ opacity: 1 - shownValue.value * progress.value }),
    [progress, shownValue],
  )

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
          // The closed bar's place, only while a panel is drawn.
          paddingBottom: shown ? fixed.bar + dockBottom + gapAbove : sg.space.xl,
          gap: sg.space.xl,
        }}
      >
        {hero}
        <View
          onLayout={(event) => {
            const { y, height } = event.nativeEvent.layout
            setActionsBottom(y + height)
          }}
          testID="home-frame-actions"
        >
          {actions}
        </View>
        <Animated.View
          style={[{ gap: sg.space.xl }, belowStyle]}
          pointerEvents={faded ? "none" : "box-none"}
          importantForAccessibility={faded ? "no-hide-descendants" : "auto"}
          accessibilityElementsHidden={faded}
          onStartShouldSetResponderCapture={() => openRef.current && shownRef.current}
          testID="home-frame-below"
        >
          {children}
        </Animated.View>
      </ScrollView>
      <View
        pointerEvents="box-none"
        style={[
          styles.dock,
          { left: sg.space.xl, right: sg.space.xl, bottom: dockBottom },
        ]}
        testID="home-frame-dock"
      >
        {activity({ room, progress, onOpenChange, onShown })}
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
