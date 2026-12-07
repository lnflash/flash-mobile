import React, { useEffect, useRef, useState } from "react"
import { Alert, Linking, PermissionsAndroid, Pressable, StyleSheet } from "react-native"
import MapView, { Marker, type MapMarker } from "react-native-maps"
import Ionicons from "react-native-vector-icons/Ionicons"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { pinColor, type MerchantMapProps } from "./merchant-map-props"

import { ClusterBadge, StreetPin } from "./ClusterBadge"
import type { MapPin } from "./world-pins"

function BadgeMarker({ pin, onPress }: { pin: MapPin; onPress: () => void }) {
  const { LL } = useI18nContext()
  const marker = useRef<MapMarker>(null)
  const title =
    "members" in pin ? `${pin.members.length} · ${LL.MapScreen.listView()}` : pin.name
  const redraw = () => marker.current?.redraw()
  useEffect(() => {
    const frame = requestAnimationFrame(redraw)
    return () => cancelAnimationFrame(frame)
  }, [title])
  return (
    <Marker
      ref={marker}
      identifier={pin.key}
      coordinate={pin.coordinate}
      anchor={{ x: 0.5, y: 0.5 }}
      title={title}
      accessibilityLabel={title}
      tracksViewChanges={false}
      onPress={onPress}
    >
      {"members" in pin ? (
        <ClusterBadge count={pin.members.length} onLayout={redraw} />
      ) : (
        <StreetPin name={pin.name} color={pinColor[pin.source]} onLayout={redraw} />
      )}
    </Marker>
  )
}
export function MerchantMapView(props: MerchantMapProps) {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const [located, setLocated] = useState(false)
  const map = useRef<MapView>(null)
  const { target } = props
  useEffect(() => {
    if (target) map.current?.animateToRegion(target, 320)
  }, [target])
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
        moveOnMarkerPress={false}
        initialRegion={props.area}
        onRegionChangeComplete={props.onArea}
        onPress={props.onMapPress}
      >
        {props.places.map((place) =>
          "members" in place || props.area.longitudeDelta <= 0.025 ? (
            <BadgeMarker
              key={place.key}
              pin={place}
              onPress={() => {
                if (!props.adding) props.onPlace(place)
              }}
            />
          ) : (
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
          ),
        )}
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
const styles = StyleSheet.create({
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
})
