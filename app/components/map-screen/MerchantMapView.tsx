import React, { useRef, useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import MapView from "react-native-maps"
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useEvent,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated"
import Ionicons from "react-native-vector-icons/Ionicons"
import { pointInViewport, type Area, type Place } from "./map-places"
import { pinColor, type MerchantMapProps } from "./merchant-map-props"

const AnimatedMap = Animated.createAnimatedComponent(MapView)
type MapSize = { width: number; height: number }

function MerchantPin({
  place,
  camera,
  size,
  onPlace,
}: {
  place: Place
  camera: SharedValue<Area>
  size: MapSize
  onPlace: (p: Place) => void
}) {
  const coordinate = place.coordinate
  const style = useAnimatedStyle(() => {
    const point = pointInViewport(coordinate, camera.value, size)
    return {
      transform: [
        { translateX: point ? point.x - 18 : -72 },
        { translateY: point ? point.y - 34 : -72 },
      ],
    }
  })
  return (
    <Animated.View pointerEvents="box-none" style={[styles.position, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={place.name}
        testID={`pin-${place.key}`}
        onPress={() => onPlace(place)}
        style={styles.pin}
      >
        <Ionicons name="location" size={34} color="#FFFFFF" style={styles.outline} />
        <Ionicons name="location" size={28} color={pinColor[place.source]} />
      </Pressable>
    </Animated.View>
  )
}

// Keep MapKit and its overlay on the same animation clock. Only the settled region
// needs to cross into React for loading places and updating the list.
export function MerchantMapView({
  area,
  places,
  adding,
  onArea,
  onMapPress,
  onPlace,
}: MerchantMapProps) {
  const initial = useRef(area).current
  const camera = useSharedValue(initial)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const onChange = useEvent<{ region: Area; continuous: boolean }>(
    (event) => {
      "worklet"
      if (!event.region || event.region.longitudeDelta <= 0) return
      camera.value = event.region
      if (!event.continuous) runOnJS(onArea)(event.region)
    },
    ["onChange"],
  )
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent: { layout } }) =>
        setSize((old) =>
          old.width === layout.width && old.height === layout.height
            ? old
            : { width: layout.width, height: layout.height },
        )
      }
    >
      <AnimatedMap
        {...{ onChange }}
        style={StyleSheet.absoluteFill}
        showsUserLocation
        initialRegion={initial}
        pitchEnabled={false}
        rotateEnabled={false}
        onPress={onMapPress}
      />
      <View style={StyleSheet.absoluteFill} pointerEvents={adding ? "none" : "box-none"}>
        {places.map((place) => (
          <MerchantPin
            key={place.key}
            place={place}
            camera={camera}
            size={size}
            onPlace={onPlace}
          />
        ))}
      </View>
    </View>
  )
}
const styles = StyleSheet.create({
  position: { position: "absolute", left: 0, top: 0 },
  pin: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    shadowOpacity: 0.3,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  outline: { position: "absolute" },
})
