/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable react-native/split-platform-components */
/* eslint-disable no-extra-boolean-cast */
/* eslint-disable no-implicit-coercion */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react/display-name */
import React, { memo, useCallback, useMemo, useState } from "react"
import {
  Alert,
  Keyboard,
  Linking,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native"
import { MerchantMapView } from "@app/components/map-screen/MerchantMapView"
import { makeStyles } from "@rneui/themed"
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
  searchText,
  paymentAddress,
} from "@app/components/map-screen/map-places"
import {
  useWorldDirectory,
  refreshDirectory,
} from "@app/components/map-screen/world-directory"
import { buildPinIndex, type MapPin } from "@app/components/map-screen/world-pins"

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
  const directory = useWorldDirectory()
  const { width } = useWindowDimensions()
  const [target, setTarget] = useState<Area>()
  const [group, setGroup] = useState<Place[]>()
  const focused = useIsFocused()
  const term = query.trim()
  const showBtc = focused && (filter === "all" || filter === "btcmap")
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
    // Keep known wallet identities when another screen covers the map.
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
  const merged = useMemo(
    () => mergePlaces(merchants, directory.places, filter),
    [merchants, directory.places, filter],
  )
  const names = useMemo(
    () =>
      merged.map((p) =>
        searchText([p.name, p.address, p.username].filter(Boolean).join(" ")),
      ),
    [merged],
  )
  const matches = useMemo(() => {
    const needle = searchText(term)
    return needle ? merged.filter((_, i) => names[i].includes(needle)) : merged
  }, [term, merged, names])
  const index = useMemo(() => buildPinIndex(merged), [merged])
  const pins = useMemo(() => {
    if (list) return []
    return (term ? buildPinIndex(matches) : index).query(area, width)
  }, [index, area, width, term, matches, list])
  const places = useMemo(() => {
    if (!list) return []
    return (group ?? (term ? matches : index.inArea(area)))
      .map((place) => ({ place, distance: distanceKm(place.coordinate, area) }))
      .sort((a, b) => a.distance - b.distance)
      .map((v) => v.place)
  }, [group, list, term, matches, index, area])
  const selectPin = (pin: MapPin) => {
    if (!("members" in pin)) {
      setSelectedMarker(pin)
      return
    }
    if (area.longitudeDelta < 0.001) {
      setGroup(pin.members)
      setList(true)
      return
    }
    let halfLon = 0,
      halfLat = 0
    for (const { coordinate } of pin.members) {
      halfLon = Math.max(
        halfLon,
        Math.abs(((coordinate.longitude - pin.coordinate.longitude + 540) % 360) - 180),
      )
      halfLat = Math.max(halfLat, Math.abs(coordinate.latitude - pin.coordinate.latitude))
    }
    setTarget({
      ...pin.coordinate,
      latitudeDelta: Math.max(0.0007, Math.min(area.latitudeDelta * 0.45, halfLat * 2.8)),
      longitudeDelta: Math.max(
        0.0007,
        Math.min(area.longitudeDelta * 0.45, halfLon * 2.8),
      ),
    })
  }
  const selectPlace = (place: Place) => {
    Keyboard.dismiss()
    if (list) {
      setTarget(undefined)
      setGroup(undefined)
      setArea({ ...place.coordinate, latitudeDelta: 0.022, longitudeDelta: 0.022 })
      setList(false)
      setQuery("")
    }
    setSelectedMarker(place)
  }
  const refreshMap = () => {
    refreshDirectory(true)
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
            // Keep the chat list under it, as in use-open-support-chat.ts.
            initial: false,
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
            setGroup(undefined)
            setQuery(value)
            setList(true)
          }}
          filter={filter}
          onFilter={(value) => {
            setGroup(undefined)
            setFilter(value)
          }}
          list={list}
          onList={() => {
            Keyboard.dismiss()
            setGroup(undefined)
            setTarget(undefined)
            setList((v) => !v)
          }}
          busy={(showBtc && directory.busy) || (filter === "flash" && flashLoading)}
          failed={showBtc && directory.failed}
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
          <MerchantMapView
            area={area}
            places={pins}
            target={target}
            adding={isAddingPin}
            onArea={setArea}
            onMapPress={handleMapPress}
            onPlace={selectPin}
          />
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
