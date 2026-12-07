/**
 * End to end through the real screens, the real access decision and the real
 * engine, with the on-device simulation switched on the way a tester does it:
 * the Developer screen switch for the signed-in account, then Send with an
 * external Ethereum address. Only the GraphQL account read is mocked. Nothing
 * here may reach a server: fetch is watched, and no USDT Send operation is
 * mocked, so any attempt would fail the run.
 */
import React from "react"
import { Switch, TextInput } from "react-native"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"
import mocks from "@app/graphql/mocks"
import { UsdtSendAccountDocument } from "@app/graphql/generated"
import SendBitcoinDestinationScreen from "@app/screens/send-bitcoin-screen/send-bitcoin-destination-screen"
import UsdtSendScreen from "@app/screens/usdt-send/usdt-send-screen"
import UsdtSendDetailScreen from "@app/screens/usdt-send/usdt-send-detail-screen"
import { UsdtSendActivity } from "@app/screens/usdt-send/usdt-send-activity"
import { UsdtSendSimulationSwitch } from "@app/screens/usdt-send/usdt-send-simulation-switch"
import { clearUsdtSendsOnLogout } from "@app/screens/usdt-send/usdt-send-store"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { ContextForScreen } from "../screens/helper"

loadLocale("en")

const TO = "0x52908400098527886E0F7030069857D2E4169EE7"

// The Send destination screen mounts the whole wallet context; under a
// loaded machine that can pass the 5 s default.
jest.setTimeout(30_000)

const account = {
  request: { query: UsdtSendAccountDocument },
  maxUsageCount: 100,
  result: {
    data: {
      me: {
        __typename: "User",
        id: "user-e2e",
        defaultAccount: {
          __typename: "ConsumerAccount",
          id: "account-e2e",
          wallets: [
            {
              __typename: "UsdtWallet",
              id: "usdt-wallet-e2e",
              balance: 0,
              walletCurrency: "USDT",
              isExternal: false,
            },
          ],
        },
      },
    },
  },
}
const allMocks = [...mocks, account] as typeof mocks

const fetchSpy = jest.fn(async () => {
  throw new Error("the device simulation must not use the network")
})
const g = globalThis as unknown as { fetch: unknown }
let realFetch: unknown

beforeEach(() => {
  realFetch = g.fetch
  g.fetch = fetchSpy
})
afterEach(async () => {
  g.fetch = realFetch
  await clearUsdtSendsOnLogout()
})

const inApp = (ui: React.ReactElement) =>
  render(<ContextForScreen mocks={allMocks}>{ui}</ContextForScreen>)
const settle = () =>
  act(
    () =>
      new Promise((r) => {
        setTimeout(r, 50)
      }),
  )

async function switchOn() {
  const view = inApp(<UsdtSendSimulationSwitch />)
  await waitFor(() =>
    expect(view.getByTestId("usdt-send-simulation-switch")).toBeTruthy(),
  )
  await act(async () => {
    fireEvent(view.UNSAFE_getByType(Switch), "valueChange", true)
  })
  await settle()
  view.unmount()
}

async function enterAddress(address: string) {
  const navigate = jest.fn()
  const view = inApp(
    <SendBitcoinDestinationScreen
      route={{
        name: "sendBitcoinDestination",
        key: "sendBitcoinDestination",
        params: { payment: "", username: "" },
      }}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      navigation={{ navigate } as any}
    />,
  )
  await act(
    () =>
      new Promise((r) => {
        setTimeout(r, 100)
      }),
  )
  const input = view.UNSAFE_getAllByType(TextInput)[0]
  fireEvent.changeText(input, address)
  await act(async () => {
    fireEvent(input, "submitEditing")
  })
  await waitFor(() => expect(navigate).toHaveBeenCalledWith("usdtSend", { address: TO }))
  view.unmount()
  return navigate.mock.calls.find(([name]) => name === "usdtSend")?.[1] as {
    address: string
  }
}

async function approve(address: string, amount: string, taps = 2) {
  const replace = jest.fn()
  const view = inApp(
    <UsdtSendScreen
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      route={{ key: "usdtSend", name: "usdtSend", params: { address } } as any}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      navigation={{ replace } as any}
    />,
  )
  await waitFor(() => expect(view.getByTestId("usdt-send-amount")).toBeTruthy())
  expect(view.getByTestId("usdt-send-simulation")).toBeTruthy()
  expect(view.getByText("SIMULATION on this phone — no funds move")).toBeTruthy()
  expect(view.getByTestId("usdt-send-to").props.children).toBe(TO)
  fireEvent.changeText(view.getByTestId("usdt-send-amount"), amount)
  await act(async () => {
    fireEvent.press(view.getByText("Review"))
  })
  await waitFor(() => expect(view.getByText("Approve and send")).toBeTruthy())
  const review = {
    amount: view.getByTestId("usdt-send-quote-amount").props.children,
    fee: view.getByTestId("usdt-send-quote-fee").props.children,
    total: view.getByTestId("usdt-send-quote-total").props.children,
  }
  await act(async () => {
    const button = view.getByText("Approve and send")
    for (let i = 0; i < taps; i += 1) fireEvent.press(button)
  })
  await waitFor(() => expect(replace).toHaveBeenCalled())
  await settle()
  view.unmount()
  expect(replace).toHaveBeenCalledTimes(1)
  return { review, params: replace.mock.calls[0][1] as { quoteId: string } }
}

async function openDetail(params: { quoteId?: string; sendId?: string }) {
  const view = inApp(
    <UsdtSendDetailScreen
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      route={{ key: "d", name: "usdtSendDetail", params } as any}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      navigation={{ goBack: jest.fn() } as any}
    />,
  )
  await waitFor(() => expect(view.getByTestId("usdt-send-status")).toBeTruthy())
  return view
}

test("Developer switch → Send → Ethereum address → review → double approve → receipt → Activity", async () => {
  await switchOn()
  const { address } = await enterAddress(TO.toLowerCase())

  const { review, params } = await approve(address, "10.00")
  expect(review).toEqual({ amount: "10.00 USDT", fee: "1.25 USDT", total: "11.25 USDT" })
  expect(params.quoteId).toMatch(/^simq-/)

  const detail = await openDetail(params)
  await waitFor(() =>
    expect(detail.getByTestId("usdt-send-status").props.children).toBe("Pending"),
  )
  expect(detail.getByTestId("usdt-send-simulation")).toBeTruthy()
  expect(detail.getByTestId("usdt-send-hash").props.children).toBe("None — simulated")
  detail.unmount()

  const activity = inApp(<UsdtSendActivity />)
  await waitFor(() => expect(activity.getByTestId("usdt-send-activity")).toBeTruthy())
  expect(activity.getAllByText("To 0x5290…9EE7")).toHaveLength(1) // one approval, one send
  expect(activity.getByText("Simulation")).toBeTruthy()
  expect(activity.getByText("-11.25 USDT")).toBeTruthy()
  activity.unmount()

  expect(fetchSpy).not.toHaveBeenCalled()
})

test("lost answer (x.23), then the app is killed: reopening from Activity shows the one send", async () => {
  await switchOn()
  const { address } = await enterAddress(TO)
  const { params } = await approve(address, "7.23", 3)

  // A fresh mount stands in for the process coming back: nothing is held in
  // component state, only the Keychain approval and the simulator file.
  const activity = inApp(<UsdtSendActivity />)
  await waitFor(() => expect(activity.getByTestId("usdt-send-activity")).toBeTruthy())
  expect(activity.getAllByText("To 0x5290…9EE7")).toHaveLength(1)
  expect(activity.getByText("Pending")).toBeTruthy()
  activity.unmount()

  const detail = await openDetail(params)
  await waitFor(() =>
    expect(detail.getByTestId("usdt-send-status").props.children).toBe("Pending"),
  )
  await act(async () => {
    fireEvent.press(detail.getByTestId("usdt-send-check-again"))
  })
  await settle()
  detail.unmount()

  const after = inApp(<UsdtSendActivity />)
  await waitFor(() => expect(after.getByTestId("usdt-send-activity")).toBeTruthy())
  expect(after.getAllByText("To 0x5290…9EE7")).toHaveLength(1)
  after.unmount()
  expect(fetchSpy).not.toHaveBeenCalled()
})

test("with the switch off, an Ethereum address does not open USDT Send", async () => {
  const navigate = jest.fn()
  const view = inApp(
    <SendBitcoinDestinationScreen
      route={{
        name: "sendBitcoinDestination",
        key: "sendBitcoinDestination",
        params: { payment: "", username: "" },
      }}
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      navigation={{ navigate } as any}
    />,
  )
  await act(
    () =>
      new Promise((r) => {
        setTimeout(r, 100)
      }),
  )
  const input = view.UNSAFE_getAllByType(TextInput)[0]
  fireEvent.changeText(input, TO)
  await act(async () => {
    fireEvent(input, "submitEditing")
  })
  await act(
    () =>
      new Promise((r) => {
        setTimeout(r, 200)
      }),
  )
  expect(navigate).not.toHaveBeenCalledWith("usdtSend", expect.anything())
  view.unmount()
  // The only network use is the schema probe, which finds no USDT Send here.
  for (const call of fetchSpy.mock.calls as unknown as [string, RequestInit][])
    expect(String(call[1]?.body)).toContain("UsdtSendProbe")
})
