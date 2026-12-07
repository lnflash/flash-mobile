import React from "react"
import { Animated, Easing, GestureResponderEvent, StyleSheet, View } from "react-native"
import Svg, { Defs, LinearGradient, Line, Path, Stop } from "react-native-svg"

import { BitcoinCoin } from "@app/components/style-guide/coins"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import type { MarketPoint } from "./price-series"

const AnimatedPath = Animated.createAnimatedComponent(Path)
const height = 184
const inset = 21
const coin = 24
const actions = [{ name: "increment" }, { name: "decrement" }]
type Props = {
  points: readonly MarketPoint[]
  selectedIndex: number | null
  onSelect: (index: number | null) => void
  label: string
  accessibilityValue: string
  rangeKey: string
}

export function nearestObservation(points: readonly MarketPoint[], time: number) {
  let index = 0
  for (let i = 1; i < points.length; i += 1) {
    if (Math.abs(points[i].time - time) < Math.abs(points[index].time - time)) index = i
  }
  return index
}

export const PriceTrace: React.FC<Props> = ({
  points,
  selectedIndex,
  onSelect,
  label,
  accessibilityValue,
  rangeKey,
}) => {
  const [width, setWidth] = React.useState(0)
  const reduceMotion = useReduceMotion()
  const sweep = React.useRef(new Animated.Value(1)).current

  const plot = React.useMemo(() => {
    if (points.length === 0 || width <= 2 * inset) return null
    let low = points[0].usd
    let high = low
    for (const { usd } of points) {
      low = Math.min(low, usd)
      high = Math.max(high, usd)
    }
    const end = points[points.length - 1].time
    const start = points[0].time
    const coords = points.map(({ time, usd }) => ({
      x:
        end === start
          ? width / 2
          : inset + ((width - 2 * inset) * (time - start)) / (end - start),
      y:
        high === low
          ? height / 2
          : inset + ((height - 2 * inset) * (high - usd)) / (high - low),
    }))
    const path = coords
      .map(({ x, y }, i) => `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`)
      .join(" ")
    const first = coords[0]
    const last = coords[coords.length - 1]
    const length = coords
      .slice(1)
      .reduce(
        (total, p, i) => total + Math.hypot(p.x - coords[i].x, p.y - coords[i].y),
        0,
      )
    return {
      coords,
      path,
      area: `${path} L${last.x},${height} L${first.x},${height} Z`,
      length,
      start,
      end,
    }
  }, [points, width])

  const hasLine = Boolean(plot?.length)
  React.useEffect(() => {
    if (reduceMotion !== false || !hasLine) {
      sweep.setValue(1)
      return
    }
    sweep.setValue(0)
    const animation = Animated.timing(sweep, {
      toValue: 1,
      duration: 1050,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
      isInteraction: false,
    })
    animation.start()
    return () => animation.stop()
  }, [sweep, reduceMotion, hasLine, rangeKey])

  const choose = ({ nativeEvent }: GestureResponderEvent) => {
    if (!plot) return
    const fraction = Math.min(
      1,
      Math.max(0, (nativeEvent.locationX - inset) / (width - 2 * inset)),
    )
    onSelect(nearestObservation(points, plot.start + fraction * (plot.end - plot.start)))
  }
  const position = selectedIndex ?? points.length - 1
  const marker = plot?.coords[position]
  const trail = Math.min(56, (plot?.length ?? 0) / 3)
  return (
    <View
      testID="bitcoin-price-trace"
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: accessibilityValue }}
      accessibilityActions={actions}
      onAccessibilityAction={({ nativeEvent }) => {
        if (nativeEvent.actionName === "increment")
          onSelect(Math.min(points.length - 1, position + 1))
        if (nativeEvent.actionName === "decrement") onSelect(Math.max(0, position - 1))
      }}
      style={styles.frame}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => true}
      onResponderGrant={choose}
      onResponderMove={choose}
      onResponderRelease={() => onSelect(null)}
      onResponderTerminate={() => onSelect(null)}
    >
      {plot && marker && (
        <View
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Svg width={width} height={height} accessible={false}>
            <Defs>
              <LinearGradient id="priceArea" x1="0%" x2="0%" y1="0%" y2="100%">
                <Stop offset="0%" stopColor="#EC9B61" stopOpacity={0.35} />
                <Stop offset="100%" stopColor="#AD6D50" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {[height / 3, (2 * height) / 3].map((y) => (
              <Line
                key={y}
                x1={inset}
                x2={width - inset}
                y1={y}
                y2={y}
                stroke="#61524B"
                strokeWidth={0.65}
                strokeDasharray="2 6"
              />
            ))}
            <Path d={plot.area} fill="url(#priceArea)" />
            <Path
              d={plot.path}
              fill="none"
              stroke="#EAA579"
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {reduceMotion === false && selectedIndex === null && trail > 0 && (
              <AnimatedPath
                d={plot.path}
                fill="none"
                stroke="#FFF2D8"
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeDasharray={[trail, plot.length + trail]}
                strokeDashoffset={sweep.interpolate({
                  inputRange: [0, 1],
                  outputRange: [trail, -plot.length],
                })}
              />
            )}
            {selectedIndex !== null && (
              <Line
                x1={marker.x}
                x2={marker.x}
                y1={5}
                y2={height - 2}
                stroke="#F5D3B5"
                strokeDasharray="2 4"
              />
            )}
          </Svg>
          <Animated.View
            style={[
              styles.coin,
              { left: marker.x - coin / 2, top: marker.y - coin / 2 },
              reduceMotion === false &&
                selectedIndex === null && {
                  transform: [
                    {
                      scale: sweep.interpolate({
                        inputRange: [0, 0.78, 0.92, 1],
                        outputRange: [1, 1, 1.18, 1],
                      }),
                    },
                  ],
                },
            ]}
          >
            <BitcoinCoin size={coin} />
          </Animated.View>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { height, width: "100%", marginTop: 10 },
  coin: { position: "absolute" },
})
