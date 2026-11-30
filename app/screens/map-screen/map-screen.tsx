/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable react-native/split-platform-components */
/* eslint-disable no-extra-boolean-cast */
/* eslint-disable no-implicit-coercion */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react/display-name */
import React, { memo, useCallback, useEffect, useMemo, useState } from "react"
import {
  Alert,
  Keyboard,
  Linking,
  PermissionsAndroid,
  Platform,
  Pressable,
  Text,
  View,
  StyleSheet,
} from "react-native"
import MapView, { Marker } from "react-native-maps"
import { makeStyles } from "@rneui/themed"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor } from "@app/rne-theme/style-guide"

// components
import { Screen } from "../../components/screen"
import {
  AddButton,
  AddPin,
  BusinessCardModal,
  MapAttribution,
  MerchantSuggestModal,
} from "@app/components/map-screen"

import MapBrowser from "@app/components/map-screen/MapBrowser"
import {
  Area,
  Filter,
  INITIAL_AREA,
  Place,
  directoryPlaces,
  mergePlaces,
  distanceKm,
  isInArea,
  searchText,
  paymentAddress,
} from "@app/components/map-screen/map-places"
import {
  viewportRequest,
  viewportRadius,
  useBtcPlaces,
} from "@app/components/map-screen/use-btc-places"

// utils
import { toastShow } from "../../utils/toast"

// hooks
import { useActivityIndicator } from "@app/hooks"
import { useIsFocused, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { usePersistentStateContext } from "@app/store/persistent-state"
import { useChatContext } from "@app/screens/chat/chatContext"
import { nip19 } from "nostr-tools"

// gql
import {
  useBusinessMapMarkersQuery,
  useMerchantMapSuggestMutation,
  useNpubByUsernameLazyQuery,
  useSettingsScreenQuery,
} from "@app/graphql/generated"
import {
  ApolloClient,
  InMemoryCache,
  createHttpLink,
  gql,
  useQuery,
} from "@apollo/client"

const httpLink = createHttpLink({
  uri: "https://api.blink.sv/graphql",
  // Add any required headers here
})

const blinkClient = new ApolloClient({
  link: httpLink,
  cache: new InMemoryCache(),
})

const BUSINESS_MAP_MARKERS_QUERY = gql`
  query businessMapMarkers {
    businessMapMarkers {
      username
      mapInfo {
        title
        coordinates {
          longitude
          latitude
        }
      }
    }
  }
`

export const MapScreen = memo(() => {
  const { toggleActivityIndicator } = useActivityIndicator()
  const styles = useStyles()
  const { LL } = useI18nContext()
  const { data } = useSettingsScreenQuery({ fetchPolicy: "cache-first" })
  const usernameTitle = data?.me?.username || LL.common.flashUser()

  const [businessName, setBusinessName] = useState("")
  const [isAddingPin, setIsAddingPin] = useState(false)
  const [modalVisible, setModalVisible] = useState(false)
  const [selectedLocation, setSelectedLocation] = useState<{
    latitude: number
    longitude: number
  }>()
  const [selectedMarker, setSelectedMarker] = useState<Place | null>(null)
  const [area, setArea] = useState<Area>(INITIAL_AREA)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [list, setList] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const focused = useIsFocused()
  const term = query.trim()
  const showBtc = focused && (filter === "all" || filter === "btcmap")
  const nearby = useBtcPlaces(viewportRequest(area), refresh, showBtc)
  const found = useBtcPlaces(
    term.length > 1 ? `name=${encodeURIComponent(term)}` : "",
    refresh,
    showBtc,
  )

  const isAuthed = useIsAuthed()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const { persistentState } = usePersistentStateContext()
  const chatEnabled = persistentState?.chatEnabled ?? false
  const { userPublicKey } = useChatContext()

  const [resolveNpub] = useNpubByUsernameLazyQuery()
  const [merchantMapSuggest] = useMerchantMapSuggestMutation()
  const {
    data: blinkData,
    error: blinkError,
    refetch: refetchBlink,
  } = useQuery(BUSINESS_MAP_MARKERS_QUERY, {
    client: blinkClient,
    fetchPolicy: "cache-first",
    skip: !focused || (filter !== "blink" && filter !== "all"),
  })
  const {
    data: flashData,
    error: flashError,
    refetch,
    loading: flashLoading,
  } = useBusinessMapMarkersQuery({
    fetchPolicy: "cache-first",
  })

  const merchants = useMemo(
    () => [
      ...directoryPlaces("flash", flashData?.businessMapMarkers ?? []),
      ...directoryPlaces("blink", blinkData?.businessMapMarkers ?? []),
    ],
    [flashData, blinkData],
  )
  const places = useMemo(() => {
    const needle = searchText(term)
    const results = mergePlaces(merchants, [...nearby.places, ...found.places], filter)
    return results
      .filter((p) =>
        needle
          ? searchText(
              [p.name, p.address, p.username].filter(Boolean).join(" "),
            ).includes(needle)
          : isInArea(p.coordinate, area),
      )
      .sort((a, b) => distanceKm(a.coordinate, area) - distanceKm(b.coordinate, area))
  }, [merchants, nearby.places, found.places, filter, term, area])

  const selectPlace = (place: Place) => {
    Keyboard.dismiss()
    if (list) {
      setArea({ ...place.coordinate, latitudeDelta: 0.022, longitudeDelta: 0.022 })
      setList(false)
      setQuery("")
    }
    setSelectedMarker(place)
  }
  const refreshMap = () => {
    setRefresh((n) => n + 1)
    refetch().catch(() => undefined)
    if (filter === "all" || filter === "blink") refetchBlink().catch(() => undefined)
  }
  const handlePayBusiness = () => {
    const address = selectedMarker && paymentAddress(selectedMarker)
    if (!address) return
    setSelectedMarker(null)
    if (isAuthed) navigation.navigate("sendBitcoinDestination", { username: address })
    else navigation.navigate("phoneFlow")
  }
  const handleGetDirections = () => {
    if (!selectedMarker) return
    const { latitude, longitude } = selectedMarker.coordinate
    setSelectedMarker(null)
    Linking.openURL(
      `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
    ).catch(() => toastShow({ message: LL.errors.generic(), type: "error" }))
  }
  const handleChat = useCallback(() => {
    if (
      !selectedMarker ||
      selectedMarker.source !== "flash" ||
      !selectedMarker.username ||
      !userPublicKey
    )
      return
    resolveNpub({
      variables: { username: selectedMarker.username },
      onCompleted: (data) => {
        const npub = data?.npubByUsername?.npub
        if (!npub) {
          Alert.alert("Chat Unavailable", "This user is not available for chat.")
          return
        }
        try {
          const decoded = nip19.decode(npub)
          if (decoded.type !== "npub") {
            Alert.alert("Chat Unavailable", "This user is not available for chat.")
            return
          }
          const merchantPubkey = decoded.data as string
          const groupId = [userPublicKey, merchantPubkey].sort().join(",")
          setSelectedMarker(null)
          ;(navigation as any).navigate("Chat", {
            screen: "messages",
            params: { groupId },
          })
        } catch {
          Alert.alert("Chat Unavailable", "This user is not available for chat.")
        }
      },
      onError: () => {
        Alert.alert("Chat Unavailable", "This user is not available for chat.")
      },
    })
  }, [selectedMarker, userPublicKey, navigation, resolveNpub])

  useEffect(() => {
    requestLocationPermission()
  }, [])

  const requestLocationPermission = useCallback(() => {
    if (Platform.OS === "android") {
      const asyncRequestLocationPermission = async () => {
        try {
          const granted = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
            {
              title: LL.MapScreen.locationPermissionTitle(),
              message: LL.MapScreen.locationPermissionMessage(),
              buttonNeutral: LL.MapScreen.locationPermissionNeutral(),
              buttonNegative: LL.MapScreen.locationPermissionNegative(),
              buttonPositive: LL.MapScreen.locationPermissionPositive(),
            },
          )
          if (granted === PermissionsAndroid.RESULTS.GRANTED) {
            console.debug("You can use the location")
          } else {
            console.debug("Location permission denied")
          }
        } catch (err: unknown) {
          if (err instanceof Error) {
            getCrashlytics().recordError(err)
          }
          console.debug(err)
        }
      }
      asyncRequestLocationPermission()
    }
  }, [])

  const handleMapPress = (event: any) => {
    if (isAddingPin) {
      const { latitude, longitude } = event.nativeEvent.coordinate
      setSelectedLocation({ latitude, longitude })
      setModalVisible(true)
      setIsAddingPin(false)
    }
  }

  const handleSubmit = () => {
    if (selectedLocation && businessName && usernameTitle) {
      setModalVisible(false)
      toggleActivityIndicator(true)
      const { latitude, longitude } = selectedLocation
      merchantMapSuggest({
        variables: {
          input: {
            latitude,
            longitude,
            title: businessName,
            username: usernameTitle,
          },
        },
      })
        .then(() => {
          toastShow({ message: "Pin added successfully!", type: "success" })
          refetch()
        })
        .catch((error: any) => {
          toastShow({ message: "Error adding pin: " + error.message })
        })
        .finally(() => {
          toggleActivityIndicator(false)
        })
    }
  }

  return (
    <Screen style={styles.center} keyboardShouldPersistTaps="handled">
      {!isAddingPin && (
        <MapBrowser
          query={query}
          onQuery={(value) => {
            setQuery(value)
            setList(true)
          }}
          filter={filter}
          onFilter={setFilter}
          list={list}
          onList={() => {
            Keyboard.dismiss()
            setList((v) => !v)
          }}
          busy={nearby.busy || found.busy || (filter === "flash" && flashLoading)}
          failed={nearby.failed || found.failed}
          onRefresh={refreshMap}
          places={places}
          onSelect={selectPlace}
        />
      )}
      {((filter === "blink" && blinkError) || (filter === "flash" && flashError)) && (
        <Text style={styles.notice}>
          {LL.MapScreen.sourceUnavailable({
            name: filter === "blink" ? "Blink" : "Flash",
          })}
        </Text>
      )}
      {!list && (
        <View style={styles.viewport}>
          <MapView
            style={StyleSheet.absoluteFill}
            showsUserLocation
            initialRegion={area}
            onRegionChangeComplete={setArea}
            onPress={handleMapPress}
          >
            {places.slice(0, 160).map((place, index) => (
              <Marker
                // The iOS map bridge applies insertions before removals. Keep annotation slots stable.
                key={Platform.OS === "ios" ? index : place.key}
                identifier={place.key}
                title={place.name}
                accessibilityLabel={place.name}
                coordinate={place.coordinate}
                tracksViewChanges={false}
                pinColor={
                  place.source === "btcmap"
                    ? "#CA6810"
                    : place.source === "blink"
                    ? "#486BC4"
                    : "#008963"
                }
                onPress={() => {
                  if (!isAddingPin) selectPlace(place)
                }}
              />
            ))}
          </MapView>
          <AddPin visible={isAddingPin} />
          {isAddingPin ? (
            <Pressable
              onPress={() => setIsAddingPin(false)}
              style={styles.cancel}
              accessibilityRole="button"
            >
              <Text style={styles.notice}>{LL.common.cancel()}</Text>
            </Pressable>
          ) : (
            <AddButton handleOnPress={setIsAddingPin} />
          )}
        </View>
      )}
      {!list && (places.length > 160 || (showBtc && viewportRadius(area) > 500)) && (
        <Text style={styles.notice}>{LL.MapScreen.zoomForMore()}</Text>
      )}
      {showBtc && <MapAttribution />}
      <MerchantSuggestModal
        isVisible={modalVisible}
        setIsVisible={setModalVisible}
        businessName={businessName}
        setBusinessName={setBusinessName}
        onSubmit={handleSubmit}
        selectedLocation={selectedLocation}
      />
      <BusinessCardModal
        item={selectedMarker}
        chatEnabled={chatEnabled && Boolean(userPublicKey)}
        currentUsername={data?.me?.username}
        onClose={() => setSelectedMarker(null)}
        onPayBusiness={handlePayBusiness}
        onGetDirections={handleGetDirections}
        onChat={handleChat}
      />
    </Screen>
  )
})

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    center: { flex: 1, backgroundColor: sg.color.page },
    viewport: { flex: 1, overflow: "hidden" },
    notice: {
      color: sg.color.textMuted,
      textAlign: "center",
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
    },
    cancel: {
      position: "absolute",
      bottom: 20,
      alignSelf: "center",
      padding: 14,
      borderRadius: 22,
      backgroundColor: sg.color.page,
    },
  }
})
