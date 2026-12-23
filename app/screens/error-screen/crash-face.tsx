import React from "react"
import { StyleSheet, View } from "react-native"
import Animated, { SharedValue, useAnimatedStyle } from "react-native-reanimated"
import Svg, { Circle, G, Path } from "react-native-svg"

/** What the bolt makes of all this. */
export type Face = "dizzy" | "ouch" | "cross" | "happy" | "charged" | "ready"

const INK = "#1B1405"
const WHITE = "#FFFFFF"
const TONGUE = "#FF6B6B"
const STAR_EYE = "#FF9F0A"

/** The face's own box: 100 units across the bolt's box, turned with its head. */
const LEFT = { x: 35.6, y: 28.6, r: 8.2 }
const RIGHT = { x: 50, y: 33.4, r: 7.2 }
const TILT = 18

/** A spiral of two and a half turns, from the middle out to radius 1. */
const SPIRAL = Array.from({ length: 41 }, (_, i) => {
  const a = (i / 40) * Math.PI * 5
  const r = i / 40
  const point = `${(r * Math.cos(a)).toFixed(3)} ${(r * Math.sin(a)).toFixed(3)}`
  return `${i ? "L" : "M"}${point}`
}).join("")

const FIVE_POINT = `M${Array.from({ length: 10 }, (_, i) => {
  const a = (i * Math.PI) / 5 - Math.PI / 2
  const r = i % 2 ? 0.46 : 1
  return `${(r * Math.cos(a)).toFixed(3)} ${(r * Math.sin(a)).toFixed(3)}`
}).join("L")}Z`

const line = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const

type Eye = typeof LEFT

/** One eye that has gone round and round; it keeps turning on the UI thread. */
const SpiralEye: React.FC<{
  eye: Eye
  size: number
  idle: SharedValue<number>
  way: 1 | -1
}> = ({ eye, size, idle, way }) => {
  const d = (eye.r * 2 * size) / 100
  const turn = useAnimatedStyle(() => ({
    transform: [{ rotate: `${idle.value * 360 * 5 * way}deg` }],
  }))
  return (
    <Animated.View
      style={[
        styles.abs,
        {
          left: (eye.x * size) / 100 - d / 2,
          top: (eye.y * size) / 100 - d / 2,
          width: d,
          height: d,
        },
        turn,
      ]}
    >
      <Svg width={d} height={d} viewBox="-1.12 -1.12 2.24 2.24">
        <Circle r={1.02} fill={WHITE} stroke={INK} strokeWidth={0.16} />
        <Path d={SPIRAL} {...line} stroke={INK} strokeWidth={0.17} scale={0.8} />
      </Svg>
    </Animated.View>
  )
}

const Ball: React.FC<{ eye: Eye; pupil: number; dx?: number; dy?: number }> = ({
  eye,
  pupil,
  dx = 0,
  dy = 0,
}) => (
  <G>
    <Circle cx={eye.x} cy={eye.y} r={eye.r} fill={WHITE} stroke={INK} strokeWidth={1.3} />
    <Circle cx={eye.x + dx} cy={eye.y + dy} r={pupil} fill={INK} />
    <Circle
      cx={eye.x + dx - pupil * 0.35}
      cy={eye.y + dy - pupil * 0.35}
      r={pupil * 0.32}
      fill={WHITE}
    />
  </G>
)

/** Eyes and brows drawn upright, then turned with the head around each eye. */
const Turned: React.FC<{ eye: Eye; children: React.ReactNode }> = ({ eye, children }) => (
  <G transform={`translate(${eye.x} ${eye.y}) rotate(${TILT})`}>{children}</G>
)

const eyes: Record<Exclude<Face, "dizzy">, React.ReactNode> = {
  ouch: (
    <G>
      <Ball eye={{ ...LEFT, r: 9.4 }} pupil={2.2} />
      <Ball eye={{ ...RIGHT, r: 8.4 }} pupil={2} />
    </G>
  ),
  cross: (
    <G>
      <Ball eye={LEFT} pupil={3.4} dx={2.2} dy={1.8} />
      <Ball eye={RIGHT} pupil={3.2} dx={1.6} dy={1.6} />
      <Turned eye={LEFT}>
        <Path d="M-9 -9.5L6.5 -3.5" {...line} stroke={INK} strokeWidth={3} />
      </Turned>
      <Turned eye={RIGHT}>
        <Path d="M-6 -3.5L8.5 -9.5" {...line} stroke={INK} strokeWidth={3} />
      </Turned>
    </G>
  ),
  happy: (
    <G>
      {[LEFT, RIGHT].map((eye) => (
        <Turned key={eye.x} eye={eye}>
          <Path d="M-5 2.5Q0 -7.5 5 2.5" {...line} stroke={INK} strokeWidth={2.8} />
        </Turned>
      ))}
    </G>
  ),
  charged: (
    <G>
      {[LEFT, RIGHT].map((eye) => (
        <G key={eye.x}>
          <Circle
            cx={eye.x}
            cy={eye.y}
            r={eye.r + 0.8}
            fill={WHITE}
            stroke={INK}
            strokeWidth={1.3}
          />
          <Path
            d={FIVE_POINT}
            transform={`translate(${eye.x} ${eye.y}) rotate(${TILT}) scale(${
              eye.r * 0.82
            })`}
            fill={STAR_EYE}
          />
        </G>
      ))}
    </G>
  ),
  ready: (
    <G>
      <Ball eye={LEFT} pupil={4.2} dx={1.4} dy={-2} />
      <Ball eye={RIGHT} pupil={3.8} dx={1.2} dy={-1.8} />
      <Turned eye={LEFT}>
        <Path d="M-8.5 -10.5L6 -7" {...line} stroke={INK} strokeWidth={2.6} />
      </Turned>
      <Turned eye={RIGHT}>
        <Path d="M-5.5 -7L8 -10" {...line} stroke={INK} strokeWidth={2.6} />
      </Turned>
    </G>
  ),
}

/** Mouths around 0,0, under the nose if it had one. */
const mouths: Record<Face, React.ReactNode> = {
  dizzy: (
    <G>
      <Path
        d="M-6 0Q-4 -3 -2 0T2 0T6 0"
        {...line}
        stroke={INK}
        strokeWidth={2}
        translateY={0.5}
      />
      <Path
        d="M1.6 1C1.2 5.6 6 5.6 5.6 0.6Z"
        fill={TONGUE}
        stroke={INK}
        strokeWidth={1}
      />
    </G>
  ),
  ouch: <Circle r={3.4} fill={INK} />,
  cross: <Path d="M-4.5 1.8Q0 -2.6 4.5 1.8" {...line} stroke={INK} strokeWidth={2.2} />,
  happy: <Path d="M-6 -2Q0 7 6 -2Z" fill={INK} stroke={INK} strokeWidth={1.2} />,
  charged: (
    <G>
      <Path d="M-6.5 -2.5Q0 9 6.5 -2.5Z" fill={INK} stroke={INK} strokeWidth={1.2} />
      <Path d="M-2.8 2.4Q0 0.4 2.8 2.4Q0 4.8 -2.8 2.4Z" fill={TONGUE} />
    </G>
  ),
  ready: <Path d="M-4.5 -0.5Q1 3.2 5 -2" {...line} stroke={INK} strokeWidth={2.2} />,
}

type Props = { face: Face; size: number; idle: SharedValue<number> }

/** The bolt's face, laid over the rendered bolt while it faces front. */
export const CrashFace: React.FC<Props> = ({ face, size, idle }) => (
  <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
      <G transform={`translate(38.4 44.6) rotate(${TILT})`}>{mouths[face]}</G>
      {face !== "dizzy" && eyes[face]}
    </Svg>
    {face === "dizzy" && (
      <>
        <SpiralEye eye={LEFT} size={size} idle={idle} way={1} />
        <SpiralEye eye={RIGHT} size={size} idle={idle} way={-1} />
      </>
    )}
  </View>
)

const styles = StyleSheet.create({ abs: { position: "absolute" } })
