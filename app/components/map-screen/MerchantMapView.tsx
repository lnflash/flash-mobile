import React, { useRef, useState } from "react"
import { Pressable, StyleSheet, View } from "react-native"
import MapView from "react-native-maps"
import Ionicons from "react-native-vector-icons/Ionicons"
import { pointInViewport } from "./map-places"
import { pinColor, type MerchantMapProps } from "./merchant-map-props"

// The installed iOS map bridge can pass a nil annotation view to MapKit. Keep MapKit
// for the basemap and gestures and place accessible buttons on its north-up projection.
export function MerchantMapView({
  area,
  places,
  adding,
  onArea,
  onMapPress,
  onPlace,
}: MerchantMapProps) {
  const initial = useRef(area).current
  const [camera, setCamera] = useState(initial)
  const [size, setSize] = useState({ width: 0, height: 0 })
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent: { layout } }) => {
        setSize((old) =>
          old.width === layout.width && old.height === layout.height ? old : layout,
        )
      }}
    >
      <MapView
        style={StyleSheet.absoluteFill}
        showsUserLocation
        initialRegion={initial}
        pitchEnabled={false}
        rotateEnabled={false}
        onRegionChange={setCamera}
        onRegionChangeComplete={(region) => {
          setCamera(region)
          onArea(region)
        }}
        onPress={onMapPress}
      />
      <View style={StyleSheet.absoluteFill} pointerEvents={adding ? "none" : "box-none"}>
        {places.map((place) => {
          const point = pointInViewport(place.coordinate, camera, size)
          if (!point) return null
          return (
            <Pressable
              key={place.key}
              accessibilityRole="button"
              accessibilityLabel={place.name}
              testID={`pin-${place.key}`}
              onPress={() => onPlace(place)}
              style={[styles.pin, { left: point.x - 18, top: point.y - 34 }]}
            >
              <Ionicons
                name="location"
                size={34}
                color="#FFFFFF"
                style={styles.outline}
              />
              <Ionicons name="location" size={28} color={pinColor[place.source]} />
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  pin: {
    position: "absolute",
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
