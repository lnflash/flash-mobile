import React from "react"
import { TextInput } from "react-native"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"
import SendBitcoinDestinationScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-destination-screen"
import { resolveUsdtSend } from "@app/screens/usdt-send/usdt-send-access"
import { ContextForScreen } from "../screens/helper"

jest.mock("@app/screens/usdt-send/usdt-send-access", () => ({
  resolveUsdtSend: jest.fn(),
}))
const resolve = resolveUsdtSend as jest.Mock

const TO = "0x52908400098527886E0F7030069857D2E4169EE7"

// The Send destination screen mounts the whole wallet context; under a
// loaded machine that can pass the 5 s default.
jest.setTimeout(30_000)
const route = {
  name: "sendBitcoinDestination",
  key: "sendBitcoinDestination",
  params: { payment: "", username: "" },
} as const

async function enter(destination: string) {
  const navigate = jest.fn()
  const view = render(
    <ContextForScreen>
      <SendBitcoinDestinationScreen
        route={route}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        navigation={{ navigate } as any}
      />
    </ContextForScreen>,
  )
  // Let the mocked wallets and network load: validation waits for them.
  await act(
    () =>
      new Promise((r) => {
        setTimeout(r, 100)
      }),
  )
  const input = view.UNSAFE_getAllByType(TextInput)[0]
  fireEvent.changeText(input, destination)
  await act(async () => {
    fireEvent(input, "submitEditing")
  })
  return { view, navigate }
}

afterEach(() => resolve.mockReset())

it("an Ethereum address opens USDT Send when this account has it", async () => {
  resolve.mockResolvedValue({ state: "ready" })
  const { navigate, view } = await enter(TO.toLowerCase())
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("usdtSend", { address: TO }))
  view.unmount()
})

it("without the capability, an Ethereum address goes nowhere new", async () => {
  resolve.mockResolvedValue({ state: "unavailable", signedIn: true })
  const { navigate, view } = await enter(TO)
  await waitFor(() => expect(resolve).toHaveBeenCalled())
  await act(async () => {})
  expect(navigate).not.toHaveBeenCalledWith("usdtSend", expect.anything())
  view.unmount()
})

it("Bitcoin and Flash destinations never ask about USDT Send", async () => {
  const { view } = await enter("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq")
  await act(
    () =>
      new Promise((r) => {
        setTimeout(r, 100)
      }),
  )
  expect(resolve).not.toHaveBeenCalled()
  view.unmount()
})
