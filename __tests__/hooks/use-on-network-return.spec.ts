import NetInfo, { NetInfoState } from "@react-native-community/netinfo"
import { renderHook } from "@testing-library/react-native"

import { useOnNetworkReturn } from "@app/hooks/use-on-network-return"

const listen = NetInfo.addEventListener as jest.Mock
const stop = jest.fn()
let say: (isConnected: boolean | null) => void

beforeEach(() => {
  jest.clearAllMocks()
  listen.mockImplementation((listener: (state: NetInfoState) => void) => {
    say = (isConnected) => listener({ isConnected } as NetInfoState)
    return stop
  })
})

it("calls once for each time the network was gone, and not before", () => {
  const onReturn = jest.fn()
  renderHook(() => useOnNetworkReturn(onReturn))
  // What NetInfo says to everyone who starts to listen.
  say(null)
  say(true)
  expect(onReturn).not.toHaveBeenCalled()

  say(false)
  say(null)
  expect(onReturn).not.toHaveBeenCalled()
  say(true)
  say(true)
  expect(onReturn).toHaveBeenCalledTimes(1)

  say(false)
  say(true)
  expect(onReturn).toHaveBeenCalledTimes(2)
})

it("listens once, calls the latest function, and stops with the screen", () => {
  const first = jest.fn()
  const second = jest.fn()
  const { rerender, unmount } = renderHook(
    ({ onReturn }: { onReturn: () => void }) => useOnNetworkReturn(onReturn),
    { initialProps: { onReturn: first } },
  )
  rerender({ onReturn: second })
  say(false)
  say(true)

  expect(listen).toHaveBeenCalledTimes(1)
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledTimes(1)
  unmount()
  expect(stop).toHaveBeenCalledTimes(1)
})
