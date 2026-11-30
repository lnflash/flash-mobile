import React, { useRef, useState } from "react"
import { Platform, Pressable, StyleSheet, View } from "react-native"
import MapView, { Marker, type MapPressEvent } from "react-native-maps"
import Ionicons from "react-native-vector-icons/Ionicons"
import { type Area, type Place, type Source, pointInViewport } from "./map-places"

const pinColor: Record<Source, string> = {
  btcmap: "#CA6810",
  blink: "#486BC4",
  flash: "#008963",
}
type Props = {
  area: Area
  places: Place[]
  adding: boolean
  onArea: (area: Area) => void
  onMapPress: (event: MapPressEvent) => void
  onPlace: (place: Place) => void
}

// The installed iOS map bridge can pass a nil annotation view to MapKit. Keep MapKit
// for the basemap and gestures and place accessible buttons on its north-up projection.
function AppleMerchantMap({ area, places, adding, onArea, onMapPress, onPlace }: Props) {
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

export function MerchantMapView(props: Props) {
  if (Platform.OS === "ios") return <AppleMerchantMap {...props} />
  return (
    <MapView
      style={StyleSheet.absoluteFill}
      showsUserLocation
      initialRegion={props.area}
      onRegionChangeComplete={props.onArea}
      onPress={props.onMapPress}
    >
      {props.places.map((place) => (
        <Marker
          key={place.key}
          identifier={place.key}
          title={place.name}
          accessibilityLabel={place.name}
          coordinate={place.coordinate}
          tracksViewChanges={false}
          pinColor={pinColor[place.source]}
          onPress={() => {
            if (!props.adding) props.onPlace(place)
          }}
        />
      ))}
    </MapView>
  )
}
const styles = StyleSheet.create({
  pin: {
    position: "absolute",
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  outline: { position: "absolute" },
})
