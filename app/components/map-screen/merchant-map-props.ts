import type { MapPressEvent } from "react-native-maps"
import type { Area, Place, Source } from "./map-places"

export const pinColor: Record<Source, string> = {
  btcmap: "#CA6810",
  blink: "#486BC4",
  flash: "#008963",
}
export type MerchantMapProps = {
  area: Area
  places: Place[]
  adding: boolean
  onArea: (area: Area) => void
  onMapPress: (event: MapPressEvent) => void
  onPlace: (place: Place) => void
}
