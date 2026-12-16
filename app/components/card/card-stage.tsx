import React, { useEffect, useRef } from "react"
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from "react-native"

import { FlashcardV2Art, flashcardV2ArtWidth } from "@app/components/flashcard-v2-art"
import { BigAmount, Glint, SgIcon, Surface } from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { timing } from "@app/rne-theme/timing"

export type CardStageState = "idle" | "focus" | "working" | "done"

export type CardStageProps = {
  design?: string | null
  /** Share of `flashcardV2ArtWidth(windowWidth)` to draw, 0.6 to 1. Default 1. */
  scale?: number
  /** Written on the card face in a frosted chip; none, no chip. */
  amount?: string
  /** Pressing the chip (the screen moves its keys to the amount). */
  onPressAmount?: () => void
  state?: CardStageState
  accessibilityLabel: string
  testID: string
}

const MIN_SCALE = 0.6
const MAX_SCALE = 1

const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))

export const CardStage: React.FC<CardStageProps> = ({
  design,
  scale = 1,
  amount,
  onPressAmount,
  state = "idle",
  accessibilityLabel,
  testID,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { width: windowWidth } = useWindowDimensions()
  const width = flashcardV2ArtWidth(windowWidth) * clampScale(scale)
  const breath = useRef(new Animated.Value(1)).current

  useEffect(() => {
    if (state !== "working") {
      breath.stopAnimation()
      breath.setValue(1)
      return undefined
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: sg.disabledOpacity,
          duration: timing.cardBreath,
          useNativeDriver: true,
        }),
        Animated.timing(breath, {
          toValue: 1,
          duration: timing.cardBreath,
          useNativeDriver: true,
        }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [state, sg.disabledOpacity, breath])

  const ringWidth = sg.space.xs / 2
  const chipLabel = `${LL.FlashcardV2.amountOnCard()}, ${amount ?? ""}`
  const chip = (
    <Surface
      look={sg.cardPill.surface}
      contentStyle={{
        paddingHorizontal: sg.space.lg,
        paddingVertical: sg.space.sm,
      }}
    >
      <BigAmount text={amount ?? ""} scale={0.5} />
    </Surface>
  )

  return (
    <View style={styles.stage} accessibilityLabel={accessibilityLabel} testID={testID}>
      <Animated.View style={{ opacity: breath }}>
        <View style={styles.card}>
          <FlashcardV2Art
            design={design}
            width={width}
            accessibilityLabel={accessibilityLabel}
            testID={`${testID}-card`}
          />
          <Glint
            size={sg.size.glint.picture}
            look={sg.cardPill.glint}
            style={[styles.glint, { top: sg.space.sm, right: sg.space.sm }]}
            testID={`${testID}-glint`}
          />
          {amount !== undefined && (
            <View style={[styles.chip, { left: sg.space.lg, bottom: sg.space.lg }]}>
              {onPressAmount ? (
                <Pressable
                  onPress={onPressAmount}
                  accessibilityRole="button"
                  accessibilityLabel={chipLabel}
                  testID={`${testID}-amount`}
                >
                  {chip}
                </Pressable>
              ) : (
                <View accessibilityLabel={chipLabel} testID={`${testID}-amount`}>
                  {chip}
                </View>
              )}
              {state === "focus" && (
                <View
                  pointerEvents="none"
                  testID={`${testID}-ring`}
                  style={[
                    styles.ring,
                    {
                      top: -ringWidth,
                      left: -ringWidth,
                      right: -ringWidth,
                      bottom: -ringWidth,
                      borderColor: sg.color.accent,
                      borderWidth: ringWidth,
                      borderRadius: sg.cardPill.surface.radius + ringWidth,
                    },
                  ]}
                />
              )}
            </View>
          )}
          {state === "done" && (
            <View
              testID={`${testID}-done`}
              style={[
                styles.badge,
                {
                  top: sg.space.sm,
                  right: sg.space.sm,
                  width: sg.size.promptBadge,
                  height: sg.size.promptBadge,
                  borderRadius: sg.size.promptBadge / 2,
                  backgroundColor: sg.color.accent,
                },
              ]}
            >
              <SgIcon
                name="check"
                size={sg.size.icon.prompt}
                look={{ ...sg.primaryButton.icon, color: sg.color.accentOnFill }}
              />
            </View>
          )}
        </View>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  stage: { alignItems: "center" },
  card: { alignSelf: "center" },
  glint: { position: "absolute" },
  chip: { position: "absolute" },
  ring: { position: "absolute" },
  badge: { position: "absolute", alignItems: "center", justifyContent: "center" },
})
