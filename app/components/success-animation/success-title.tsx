import React, { useEffect, useState } from "react"
import {
  NativeSyntheticEvent,
  StyleProp,
  StyleSheet,
  Text,
  TextLayoutLine,
  TextLayoutEventData,
  TextStyle,
  View,
} from "react-native"
import Animated, {
  Easing,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated"
import Svg, {
  Defs,
  G,
  LinearGradient,
  Mask,
  Rect,
  Stop,
  Text as SvgText,
} from "react-native-svg"

import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import { SPIN_MS } from "./config"

/**
 * The success words in the logo's dress: glossy gold letters with the green
 * body set down and to the left, and one shine that crosses them just after
 * the bolt's own. The words are laid out by a real Text (it keeps wrapping,
 * any language and screen readers), drawn see-through, and each laid-out line
 * is painted over it in SVG.
 */

const SHEEN_DELAY = SPIN_MS + 150
const SHEEN_MS = 520
const FONT = "Inter-SemiBold"

/** Gold face, deeper below; green body; as the bolt draws them. */
const LOOKS = {
  lit: { top: "#FFF3A6", bottom: "#FFC21A", body: "#2BD47F", edge: "none" },
  bevel: { top: "#FFD84A", bottom: "#E9A200", body: "#12A150", edge: "#C98A00" },
} as const

/** Mask and gloss white; the Text underneath is see-through. */
const WHITE = "#FFFFFF"
const CLEAR = "transparent"

const AnimatedRect = Animated.createAnimatedComponent(Rect)

type Props = {
  children: string
  fontSize?: number
  style?: StyleProp<TextStyle>
  testID?: string
  /** From testProps: the e2e tests find the words by this label. */
  accessible?: boolean
  accessibilityLabel?: string
  accessibilityRole?: "header" | "alert" | "text"
}

let ids = 0

export const SuccessTitle: React.FC<Props> = ({
  children,
  fontSize = 30,
  style,
  testID,
  accessible,
  accessibilityLabel,
  accessibilityRole = "header",
}) => {
  const sg = useStyleGuide()
  const look = LOOKS[sg.logo === "lit" ? "lit" : "bevel"]
  const reduceMotion = useReduceMotion()
  const [lines, setLines] = useState<TextLayoutLine[]>([])
  const [width, setWidth] = useState(0)
  const [id] = useState(() => `st${(ids += 1)}`)
  const p = useSharedValue(0)
  const lineHeight = Math.round(fontSize * 1.2)
  const height = lines.length ? lines[lines.length - 1].y + lineHeight : 0

  useEffect(() => {
    if (reduceMotion !== false) return
    p.value = withDelay(
      SHEEN_DELAY,
      withTiming(1, { duration: SHEEN_MS, easing: Easing.inOut(Easing.quad) }),
    )
  }, [reduceMotion, p])

  const sheenProps = useAnimatedProps(
    () => ({
      x: -0.3 * width + p.value * 1.6 * width,
      opacity: p.value > 0 && p.value < 1 ? 1 : 0,
    }),
    // Named for Jest, which runs without the Reanimated Babel plugin.
    [width],
  )

  const onTextLayout = (e: NativeSyntheticEvent<TextLayoutEventData>) =>
    setLines(e.nativeEvent.lines)

  const body = { x: -fontSize * 0.05, y: fontSize * 0.045 }
  type Paint = { fill: string; dx?: number; dy?: number; stroke?: string }
  const glyphs = ({ fill, dx = 0, dy = 0, stroke = "none" }: Paint) =>
    lines.map((l, i) => (
      <SvgText
        key={i}
        x={l.x + l.width / 2 + dx}
        y={l.y + l.ascender + dy}
        textAnchor="middle"
        fontFamily={FONT}
        fontSize={fontSize}
        fill={fill}
        stroke={stroke}
        strokeWidth={stroke === "none" ? 0 : 0.6}
      >
        {l.text.trimEnd()}
      </SvgText>
    ))

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      testID={testID}
    >
      <Text
        onTextLayout={onTextLayout}
        accessible={accessible}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole={accessibilityRole}
        style={[
          styles.text,
          { fontSize, lineHeight, fontFamily: FONT },
          style,
          styles.clear,
        ]}
      >
        {children}
      </Text>
      {width > 0 && height > 0 && (
        <Svg
          width={width}
          height={height}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <LinearGradient id={`${id}f`} x1={0} y1={0} x2={0} y2={1}>
              <Stop offset={0} stopColor={look.top} />
              <Stop offset={1} stopColor={look.bottom} />
            </LinearGradient>
            <LinearGradient id={`${id}g`} x1={0} y1={0} x2={0} y2={1}>
              <Stop offset={0} stopColor="#FFFFFF" stopOpacity={0.75} />
              <Stop offset={0.45} stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient>
            <LinearGradient id={`${id}s`} x1={0} y1={0} x2={1} y2={0}>
              <Stop offset={0} stopColor="#FFFFFF" stopOpacity={0} />
              <Stop offset={0.5} stopColor="#FFFFFF" stopOpacity={0.9} />
              <Stop offset={1} stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient>
            <Mask
              id={`${id}m`}
              maskUnits="userSpaceOnUse"
              x={0}
              y={0}
              width={width}
              height={height}
            >
              {glyphs({ fill: WHITE })}
            </Mask>
          </Defs>
          {glyphs({ fill: look.body, dx: body.x, dy: body.y })}
          {glyphs({ fill: `url(#${id}f)`, stroke: look.edge })}
          <G mask={`url(#${id}m)`}>
            {lines.map((l, i) => (
              <Rect
                key={i}
                x={0}
                y={l.y + l.ascender - fontSize * 0.75}
                width={width}
                height={fontSize * 0.75}
                fill={`url(#${id}g)`}
              />
            ))}
            <AnimatedRect
              y={0}
              width={fontSize * 2.2}
              height={height}
              fill={`url(#${id}s)`}
              animatedProps={sheenProps}
            />
          </G>
        </Svg>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "stretch" },
  text: { textAlign: "center" },
  // Laid out and read aloud, but the SVG paints the letters.
  clear: { color: CLEAR },
})
