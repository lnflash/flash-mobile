import React, { useEffect, useRef, useState } from "react"
import {
  Alert,
  Linking,
  PermissionsAndroid,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native"
import MapView, { Marker, type MapPressEvent } from "react-native-maps"
import Ionicons from "react-native-vector-icons/Ionicons"
import { type Area, type Place, type Source, pointInViewport } from "./map-places"

import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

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

function AndroidMerchantMap(props: Props) {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const [located, setLocated] = useState(false)
  const map = useRef<MapView>(null)
  const centerOnFix = useRef(false)
  const permission = PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION
  useEffect(() => {
    let current = true
    PermissionsAndroid.check(permission)
      .then((allowed) => {
        if (current) setLocated(allowed)
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [permission])
  const locate = async () => {
    try {
      const result = await PermissionsAndroid.request(permission)
      if (result === PermissionsAndroid.RESULTS.GRANTED) {
        centerOnFix.current = true
        setLocated(true)
      } else if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
        Alert.alert(
          LL.MapScreen.locationPermissionTitle(),
          LL.MapScreen.locationPermissionMessage(),
          [
            { text: LL.common.cancel(), style: "cancel" },
            {
              text: LL.MapScreen.locationPermissionPositive(),
              onPress: () => {
                Linking.openSettings().catch(() => undefined)
              },
            },
          ],
        )
      }
    } catch {
      setLocated(false)
    }
  }
  return (
    <>
      <MapView
        style={StyleSheet.absoluteFill}
        ref={map}
        showsUserLocation={located}
        showsMyLocationButton={located}
        onUserLocationChange={({ nativeEvent: { coordinate } }) => {
          if (!coordinate || !centerOnFix.current) return
          centerOnFix.current = false
          map.current?.animateToRegion(
            {
              latitude: coordinate.latitude,
              longitude: coordinate.longitude,
              latitudeDelta: 0.08,
              longitudeDelta: 0.08,
            },
            300,
          )
        }}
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
      {!located && (
        <Pressable
          testID="map-locate"
          accessibilityRole="button"
          accessibilityLabel={LL.MapScreen.locationPermissionTitle()}
          style={[styles.locate, { backgroundColor: sg.color.page }]}
          onPress={locate}
        >
          <Ionicons name="locate-outline" size={23} color={sg.color.text} />
        </Pressable>
      )}
    </>
  )
}
export function MerchantMapView(props: Props) {
  return Platform.OS === "ios" ? (
    <AppleMerchantMap {...props} />
  ) : (
    <AndroidMerchantMap {...props} />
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
  locate: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },
  outline: { position: "absolute" },
})
