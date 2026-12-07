import type { MapPressEvent } from "react-native-maps"
import type { Area, Source } from "./map-places"

import type { MapPin } from "./world-pins"

export const pinColor: Record<Source, string> = {
  btcmap: "#CA6810",
  blink: "#486BC4",
  flash: "#008963",
}
export type MerchantMapProps = {
  area: Area
  places: MapPin[]
  target?: Area
  adding: boolean
  onArea: (area: Area) => void
  onMapPress: (event: MapPressEvent) => void
  onPlace: (place: MapPin) => void
}
