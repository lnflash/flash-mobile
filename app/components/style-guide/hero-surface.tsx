import React from "react"
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native"
import LinearGradient from "react-native-linear-gradient"
import Svg, { Defs, LinearGradient as SvgGradient, Rect, Stop } from "react-native-svg"

import { gradientPoints, useStyleGuide } from "@app/rne-theme/style-guide"

import { Glint } from "./glint"
import { Surface } from "./surface"

type Props = {
  /** The card's height; the home screen's hero height when left out. */
  height?: number
  /** The inner ring's colour; the style guide's ring when left out. */
  ringColor?: string
  contentStyle?: StyleProp<ViewStyle>
  children: React.ReactNode
  testID?: string
}

/**
 * The hero surface: the page's one large card. A surface with a band of light
 * across it, an inner ring, a glint in its corner and, on Obsidian, a bright
 * line along its top edge.
 */
export const HeroSurface: React.FC<Props> = ({
  height,
  ringColor,
  contentStyle,
  children,
  testID,
}) => {
  const sg = useStyleGuide()
  const { hero } = sg
  const backdrop = (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {sg.mode === "dark" ? (
        <DarkHeroSheen />
      ) : (
        <LinearGradient
          colors={hero.sheen.colors}
          {...gradientPoints(90)}
          style={[
            styles.absolute,
            {
              top: hero.sheen.top,
              left: hero.sheen.left,
              width: hero.sheen.width,
              height: hero.sheen.height,
              transform: [{ rotate: hero.sheen.rotate }],
            },
          ]}
        />
      )}
      {hero.edgeLine && (
        <LinearGradient
          colors={hero.edgeLine}
          {...gradientPoints(90)}
          style={styles.edgeLine}
          testID="hero-edge-line"
        />
      )}
      <View
        style={[
          styles.absolute,
          styles.ring,
          {
            top: sg.size.heroInset,
            left: sg.size.heroInset,
            right: sg.size.heroInset,
            bottom: sg.size.heroInset,
            borderRadius: hero.ring.radius,
            borderColor: ringColor ?? hero.ring.borderColor,
          },
          hero.ring.inset ? { boxShadow: hero.ring.inset } : null,
        ]}
      />
      <Glint
        size={sg.size.glint.hero}
        look={hero.glint}
        style={[styles.absolute, { top: hero.glintTop, right: hero.glintRight }]}
        testID="hero-glint"
      />
    </View>
  )
  return (
    <Surface
      look={hero.surface}
      style={{ height: height ?? sg.size.heroHeight }}
      contentStyle={contentStyle}
      backdrop={backdrop}
      testID={testID}
    >
      {children}
    </Surface>
  )
}

/** Paint the rotated band from the Home design in card coordinates. Its sides
 * fade to zero alpha without compositing a rotated rectangular layer. */
const DarkHeroSheen = () => {
  const { sheen } = useStyleGuide().hero
  const radians = (parseFloat(sheen.rotate) * Math.PI) / 180
  const x = sheen.left + sheen.width / 2
  const y = sheen.top + sheen.height / 2
  const dx = (Math.cos(radians) * sheen.width) / 2
  const dy = (Math.sin(radians) * sheen.width) / 2
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} accessible={false}>
      <Defs>
        <SvgGradient
          id="heroSheen"
          gradientUnits="userSpaceOnUse"
          x1={x - dx}
          y1={y - dy}
          x2={x + dx}
          y2={y + dy}
        >
          <Stop offset={0} stopColor="#fff" stopOpacity={0} />
          <Stop offset={0.5} stopColor="#fff" stopOpacity={0.12} />
          <Stop offset={1} stopColor="#fff" stopOpacity={0} />
        </SvgGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#heroSheen)" />
    </Svg>
  )
}

const styles = StyleSheet.create({
  absolute: {
    position: "absolute",
  },
  ring: {
    borderWidth: 1,
  },
  edgeLine: {
    position: "absolute",
    top: 0,
    left: "12%",
    right: "12%",
    height: 1,
  },
})
