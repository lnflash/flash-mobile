import React, { useEffect, useRef, useState } from "react"
import { Animated, Dimensions, StyleSheet, Text, View } from "react-native"

import { FlashLogo, Glint, HeroSurface } from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

/** Width over height of the physical card. */
const CARD_RATIO = 1.586

/** A see-through white frost; the guide has no token for one. */
const FROST = "rgba(255, 255, 255, 0.55)"

type Props = {
  last4?: string
  expiry?: string
  frozen: boolean
  shimmer: boolean
}

/**
 * The card's face: the Flash logo, the last four digits and expiry when the
 * card is issued, the VISA wordmark drawn as text, a frost when frozen and an
 * optional sweep of light while the card is being made.
 */
export const VisaCardArt: React.FC<Props> = ({ last4, expiry, frozen, shimmer }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const [width, setWidth] = useState(() =>
    Math.max(0, Dimensions.get("window").width - 2 * sg.space.page),
  )
  const sweep = useRef(new Animated.Value(0)).current

  useEffect(() => {
    if (!shimmer) {
      return undefined
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(sweep, {
          toValue: 1,
          duration: 1400,
          useNativeDriver: false,
        }),
        Animated.timing(sweep, {
          toValue: 0,
          duration: 0,
          useNativeDriver: false,
        }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [shimmer, sweep])

  const height = width > 0 ? width / CARD_RATIO : undefined
  const glintSize = sg.size.glint.hero
  const travel = sweep.interpolate({
    inputRange: [0, 1],
    outputRange: [-glintSize, Math.max(width, 0) + glintSize],
  })

  return (
    <View
      style={styles.wrap}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      testID="visa-card-art-wrap"
    >
      <HeroSurface height={height} contentStyle={styles.content} testID="visa-card-art">
        <View style={[styles.top, { padding: sg.space.xl }]}>
          <FlashLogo width={Math.round(sg.size.logo.width * 0.8)} />
        </View>
        <View style={[styles.bottom, { padding: sg.space.xl }]}>
          <View style={styles.details}>
            {last4 ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.number,
                  { color: sg.color.text, fontFamily: sg.font.semibold },
                ]}
              >
                {`•••• ${last4}`}
              </Text>
            ) : null}
            {expiry ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.expiry,
                  { color: sg.color.textMuted, fontFamily: sg.font.medium },
                ]}
              >
                {expiry}
              </Text>
            ) : null}
          </View>
          <Text
            style={[styles.brand, { color: sg.color.text, fontFamily: sg.font.bold }]}
          >
            VISA
          </Text>
        </View>
        {frozen && (
          <View
            testID="visa-card-frozen"
            style={[StyleSheet.absoluteFill, styles.frozen, styles.frost]}
          >
            <Text
              style={[
                styles.frozenText,
                { color: sg.color.text, fontFamily: sg.font.semibold },
              ]}
            >
              {LL.VisaCard.frozen()}
            </Text>
          </View>
        )}
        {shimmer && (
          <Animated.View
            pointerEvents="none"
            style={[styles.sweep, { transform: [{ translateX: travel }] }]}
          >
            <Glint size={glintSize} look={sg.hero.glint} testID="visa-card-shimmer" />
          </Animated.View>
        )}
      </HeroSurface>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "stretch",
  },
  content: {
    flex: 1,
    justifyContent: "space-between",
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
  },
  bottom: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  details: {
    flexShrink: 1,
  },
  number: {
    fontSize: 18,
    letterSpacing: 2,
    fontVariant: ["tabular-nums"],
  },
  expiry: {
    fontSize: 13,
    letterSpacing: 1,
    fontVariant: ["tabular-nums"],
  },
  brand: {
    fontSize: 24,
    letterSpacing: 1,
  },
  frozen: {
    alignItems: "center",
    justifyContent: "center",
  },
  frost: {
    backgroundColor: FROST,
  },
  frozenText: {
    fontSize: 18,
    letterSpacing: 0.5,
  },
  sweep: {
    position: "absolute",
    top: 20,
    left: 0,
  },
})
