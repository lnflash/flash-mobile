import React from "react"
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native"
import LinearGradient from "react-native-linear-gradient"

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
