import NetInfo, { NetInfoState } from "@react-native-community/netinfo"
import { renderHook } from "@testing-library/react-native"

import { useOnNetworkChange } from "@app/hooks/use-on-network-change"

const listen = NetInfo.addEventListener as jest.Mock
const stop = jest.fn()
const onChange = jest.fn()
let say: (type: string, isInternetReachable: boolean | null) => void

beforeEach(() => {
  jest.clearAllMocks()
  listen.mockImplementation((listener: (state: NetInfoState) => void) => {
    say = (type, isInternetReachable) => {
      const isConnected = type === "unknown" ? null : type !== "none"
      listener({ type, isConnected, isInternetReachable } as NetInfoState)
    }
    return stop
  })
})

/** What the phone says, one after the other, and how many calls each brought. */
const callsFor = (...states: [string, boolean | null][]) => {
  renderHook(() => useOnNetworkChange(onChange))
  return states.map((state) => {
    onChange.mockClear()
    say(...state)
    return onChange.mock.calls.length
  })
}

it("takes the first network it hears of as the one that was there", () => {
  expect(callsFor(["unknown", null], ["wifi", null], ["wifi", true])).toEqual([0, 0, 0])
})

it("calls for every network the phone joins after airplane mode", () => {
  const states: [string, boolean | null][] = [
    ["wifi", true],
    ["none", false],
    ["cellular", null],
    ["cellular", false],
    ["wifi", null],
    ["wifi", true],
    ["wifi", true],
  ]
  expect(callsFor(...states)).toEqual([0, 0, 1, 0, 1, 1, 0])
})

it("calls when Wi-Fi comes back to a phone that had mobile data all along", () => {
  expect(callsFor(["wifi", true], ["cellular", null], ["wifi", null])).toEqual([0, 1, 1])
})

it("calls when the internet comes back on the same network", () => {
  expect(
    callsFor(["wifi", true], ["wifi", false], ["wifi", null], ["wifi", true]),
  ).toEqual([0, 0, 0, 1])
})

it("listens once, calls the latest function, and stops with the screen", () => {
  const first = jest.fn()
  const second = jest.fn()
  const { rerender, unmount } = renderHook(
    (props: { onChange: () => void }) => useOnNetworkChange(props.onChange),
    { initialProps: { onChange: first } },
  )
  rerender({ onChange: second })
  say("none", false)
  say("wifi", null)

  expect(listen).toHaveBeenCalledTimes(1)
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledTimes(1)
  unmount()
  expect(stop).toHaveBeenCalledTimes(1)
})
