import React from "react"
import { Image, StyleProp, StyleSheet, View, ViewStyle } from "react-native"
import { useTheme } from "@rneui/themed"

import { CARD_ART, CARD_PALETTE, CardArtV2 } from "./cardArtV2"

import doctorBird from "./faces/doctor-bird.png"
import flashBolt from "./faces/fl1.png"
import foxy from "./faces/fx1.png"
import beaker from "./faces/el1.png"
import borderless from "./faces/obp.png"
import ocean from "./faces/ocean.png"
import retro from "./faces/retro.png"

// The registry and Foxy's iOS app use two spellings for these first two Foxy designs.
const faces = new Map([
  ["FL1", flashBolt],
  ["FL2", doctorBird],
  ["FX1", foxy],
  ["001", foxy],
  ["EL1", beaker],
  ["002", beaker],
  ["OBP", borderless],
  ["011", borderless],
  ["008", ocean],
  ["009", retro],
])

/** Kept either side of the card on a phone too narrow for the full 320 dp. */
const SIDE_MARGIN = 24

/**
 * The card's width on a window this wide: one art unit per dp (320), narrower
 * only to keep SIDE_MARGIN either side. FlashcardV2Art takes its height from
 * it, at the card's aspect.
 */
export const flashcardV2ArtWidth = (windowWidth: number) =>
  Math.min(CARD_ART.width, windowWidth - 2 * SIDE_MARGIN)

type Props = {
  width: number
  design?: string | null
  /** What a screen reader says for the card; the art itself has no text. */
  accessibilityLabel: string
  style?: StyleProp<ViewStyle>
  testID?: string
}

export const FlashcardV2Art: React.FC<Props> = ({
  width,
  accessibilityLabel,
  design,
  style,
  testID,
}) => {
  const { mode } = useTheme().theme
  const face = design ? faces.get(design) : undefined
  const background = face ? styles.printed : undefined
  const k = width / CARD_ART.width
  // The art's own ISO corner at this size: a fixed radius would crop the
  // art's corner or show the base around it.
  const borderRadius = CARD_ART.radius * k
  const size = { width, height: CARD_ART.height * k, borderRadius }
  return (
    // The shadow is on this view and the clip on the inner one: on iOS a view
    // that clips its content clips its own shadow too.
    <View
      style={[styles.card, background, size, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      <View style={[styles.clip, background, { borderRadius }]}>
        {face ? (
          <Image
            source={face}
            resizeMode="contain"
            style={styles.face}
            accessible={false}
            testID={`flashcard-face-${design}`}
          />
        ) : (
          <CardArtV2 />
        )}
      </View>
      {/* Over the art: a border on either view above would inset the art by
          its width and squash it. */}
      {mode === "light" && (
        <View pointerEvents="none" style={[styles.outline, { borderRadius }]} />
      )}
    </View>
  )
}

const TRANSPARENT = "transparent"

const styles = StyleSheet.create({
  card: {
    // The art's base under it, so an anti-aliased corner never fringes the
    // screen's colour.
    backgroundColor: CARD_PALETTE.base,
    shadowColor: CARD_PALETTE.black,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  face: { width: "100%", height: "100%" },
  printed: { backgroundColor: TRANSPARENT },
  clip: {
    ...StyleSheet.absoluteFillObject,
    overflow: "hidden",
    backgroundColor: CARD_PALETTE.base,
  },
  outline: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1,
    borderColor: CARD_PALETTE.greenDeep,
  },
})
