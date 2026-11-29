import React from "react"
import { StyleSheet, Text, View } from "react-native"
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg"

import { useStyleGuide } from "@app/rne-theme/style-guide"

import { Surface } from "./surface"

/** The bolt of the Flash logo, on the logo's own grid. */
const BOLT = "M790 190L754 290H842L802 400"
const STROKE = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const

type Fit = { size: number; minSize: number; fitChars: number }

/**
 * The type size for an address of `chars` characters: full size up to
 * `fitChars`, then smaller in step with the length, never under `minSize`.
 * Past that the middle of the name is cut; the host is never cut.
 */
export const addressTypeSize = (chars: number, fit: Fit): number =>
  chars <= fit.fitChars
    ? fit.size
    : Math.max(fit.minSize, Math.floor((fit.size * fit.fitChars) / chars))

type Props = {
  /** The name as typed; empty shows the placeholder. */
  name: string
  /** The Lightning address host, from the app's instance setting. */
  host: string
  /** The quiet word shown before anything is typed. */
  placeholder: string
  /** Taken or invalid: red and struck through. */
  error?: boolean
  testID?: string
}

/** A Lightning address on a pill: the bolt, the name, and the whole host. */
export const AddressPill: React.FC<Props> = ({
  name,
  host,
  placeholder,
  error = false,
  testID,
}) => {
  const sg = useStyleGuide()
  const { pill, address, bolt } = sg.nameCard
  const shown = name.length > 0 ? name : placeholder
  const fontSize = addressTypeSize(shown.length + host.length + 1, address)
  let nameColor = address.name
  if (error) {
    nameColor = address.errorName
  } else if (name.length === 0) {
    nameColor = address.placeholder
  }
  const struck = error
    ? ({
        textDecorationLine: "line-through",
        textDecorationColor: sg.nameCard.danger,
      } as const)
    : null
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${shown}@${host}`}
      style={styles.wrap}
      testID={testID}
    >
      <Surface
        look={error ? pill.error : pill.normal}
        style={{ height: pill.height }}
        contentStyle={[
          styles.row,
          {
            paddingLeft: pill.paddingLeft,
            paddingRight: pill.paddingRight,
            gap: sg.space.sm,
          },
        ]}
      >
        <View
          style={[
            error && { opacity: bolt.errorOpacity },
            { marginLeft: sg.space.tight, marginRight: sg.space.xs },
          ]}
          testID="address-bolt"
        >
          <Svg width={bolt.width} height={bolt.height} viewBox="700 150 180 300">
            <Defs>
              <LinearGradient
                id="addressBoltGreen"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="158"
                x2="0"
                y2="440"
              >
                {bolt.green.map((color, i) => (
                  <Stop key={color} offset={bolt.greenStops[i]} stopColor={color} />
                ))}
              </LinearGradient>
              <LinearGradient
                id="addressBoltYellow"
                gradientUnits="userSpaceOnUse"
                x1="722"
                y1="158"
                x2="874"
                y2="432"
              >
                {bolt.yellow.map((color, i) => (
                  <Stop key={color} offset={bolt.yellowStops[i]} stopColor={color} />
                ))}
              </LinearGradient>
            </Defs>
            <Path
              d={BOLT}
              {...STROKE}
              stroke={bolt.shadow}
              strokeWidth={64}
              transform="translate(-26 20)"
            />
            <Path
              d={BOLT}
              {...STROKE}
              stroke="url(#addressBoltGreen)"
              strokeWidth={64}
              transform="translate(-14 10)"
            />
            <Path
              d={BOLT}
              {...STROKE}
              stroke="url(#addressBoltYellow)"
              strokeWidth={64}
            />
            <Path
              d={BOLT}
              {...STROKE}
              stroke={bolt.edge}
              strokeWidth={12}
              transform="translate(13 11)"
            />
            <Path
              d={BOLT}
              {...STROKE}
              stroke={bolt.light}
              strokeWidth={14}
              transform="translate(-10 -9)"
            />
          </Svg>
        </View>
        <Text
          numberOfLines={1}
          ellipsizeMode="middle"
          style={[
            styles.name,
            {
              fontSize,
              fontFamily: sg.font.bold,
              letterSpacing: address.nameTracking,
              color: nameColor,
            },
            struck,
          ]}
          testID="address-name"
        >
          {shown}
        </Text>
        {!error && (
          <View
            style={{
              width: address.caret.width,
              height: address.caret.height,
              borderRadius: address.caret.width / 2,
              backgroundColor: address.caret.color,
            }}
            testID="address-caret"
          />
        )}
        <Text
          style={[
            styles.host,
            {
              fontSize,
              fontFamily: sg.font.semibold,
              letterSpacing: address.hostTracking,
              color: error ? address.errorHost : address.host,
            },
            struck,
          ]}
          testID="address-host"
        >
          {`@${host}`}
        </Text>
      </Surface>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "center",
    maxWidth: "100%",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  name: {
    flexShrink: 1,
  },
  host: {
    flexShrink: 0,
  },
})
