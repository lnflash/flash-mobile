// react-native-maps reports the camera under two events on iOS. The view follows both
// on the UI thread, and only the settled region reaches React, so a wrong name here
// means pins that never move and places that never load.
import * as React from "react"
import { render } from "@testing-library/react-native"

import { MerchantMapView } from "@app/components/map-screen/MerchantMapView"

type Handler = (event: { eventName: string; region?: unknown }) => void
const mockUseEvent = jest.fn((_handler: Handler, _names: string[]) => undefined)

jest.mock("react-native-reanimated", () => {
  const { View } = jest.requireActual("react-native")
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: () => View },
    runOnJS: (fn: unknown) => fn,
    useAnimatedStyle: () => ({}),
    useEvent: (handler: Handler, names: string[]) => mockUseEvent(handler, names),
    useSharedValue: <T,>(value: T) => ({ value }),
  }
})
jest.mock("react-native-maps", () => ({ __esModule: true, default: () => null }))

const region = { latitude: 18, longitude: -77, latitudeDelta: 1, longitudeDelta: 1 }

it("reports the region once the map settles, not while it moves", () => {
  const onArea = jest.fn()
  render(
    <MerchantMapView
      area={region}
      places={[]}
      adding={false}
      onArea={onArea}
      onMapPress={jest.fn()}
      onPlace={jest.fn()}
    />,
  )
  const [handler, names] = mockUseEvent.mock.calls[0]
  expect(names).toEqual(["onRegionChange", "onRegionChangeComplete"])

  handler({ eventName: "12onRegionChange", region })
  expect(onArea).not.toHaveBeenCalled()

  handler({ eventName: "12onRegionChangeComplete", region })
  expect(onArea).toHaveBeenCalledWith(region)
})
