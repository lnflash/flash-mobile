import React from "react"
import { AppState } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"
import TypesafeI18n from "@app/i18n/i18n-react"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { localSimulation, type SimState } from "@app/screens/usdt-send/local-simulation"
import {
  makeSender,
  uuidV4,
  type Approval,
  type Tracked,
} from "@app/screens/usdt-send/usdt-send-engine"
import type { SendAccess } from "@app/screens/usdt-send/usdt-send-access"
import { UsdtSendView } from "@app/screens/usdt-send/usdt-send-screen"
import { UsdtSendDetailView } from "@app/screens/usdt-send/usdt-send-detail-screen"
import { UsdtSendActivityView } from "@app/screens/usdt-send/usdt-send-activity"

jest.mock("@react-navigation/native", () => ({ useIsFocused: () => true }))
jest.mock("@app/components/screen", () => ({
  Screen: jest.requireActual("react-native").View,
}))

loadLocale("en")

const TO = "0x52908400098527886E0F7030069857D2E4169EE7"

function readyAccess(clock: () => number = Date.now): {
  access: Extract<SendAccess, { state: "ready" }>
  sim: ReturnType<typeof localSimulation>
} {
  let state: SimState | null = null
  let approvals: Approval[] = []
  let n = 0
  const sim = localSimulation(
    "w",
    {
      read: async () => state && JSON.parse(JSON.stringify(state)),
      write: async (s) => {
        state = JSON.parse(JSON.stringify(s))
      },
    },
    clock,
  )
  const capability = {
    mode: "SIMULATED" as const,
    simulated: true,
    walletId: "w",
    minAmount: "1.00",
    maxAmount: "1000.00",
    simulatedBalance: "500.00",
    unavailableReason: null,
  }
  const sender = makeSender({
    scope: "screen",
    capability,
    transport: sim,
    store: {
      list: async () => approvals.map((a) => ({ ...a })),
      put: async (a) => {
        approvals = [{ ...a }, ...approvals.filter((x) => x.quoteId !== a.quoteId)]
      },
    },
    newKey: async () => {
      const start = n
      n += 16
      return uuidV4(Array.from({ length: 16 }, (_, i) => start + i + 1))
    },
    now: clock,
  })
  return {
    access: { state: "ready", sender, capability, source: "device", scope: "screen" },
    sim,
  }
}

const wrap = (ui: React.ReactElement) =>
  render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <TypesafeI18n locale="en">{ui}</TypesafeI18n>
    </ThemeProvider>,
  )

beforeEach(() => {
  Object.defineProperty(AppState, "currentState", {
    configurable: true,
    writable: true,
    value: "active",
  })
})

async function approveThrough(amount: string) {
  const { access, sim } = readyAccess()
  const approved = jest.fn<void, [Tracked]>()
  const view = wrap(
    <UsdtSendView
      access={access}
      address={TO.toLowerCase()}
      onRetryAccess={jest.fn()}
      onApproved={approved}
    />,
  )
  expect(view.getByTestId("usdt-send-simulation")).toBeTruthy()
  expect(view.getByText("SIMULATION on this phone — no funds move")).toBeTruthy()
  expect(view.getByTestId("usdt-send-to").props.children).toBe(TO)
  expect(view.getByTestId("usdt-send-network").props.children).toBe("Ethereum (ERC-20)")
  fireEvent.changeText(view.getByTestId("usdt-send-amount"), amount)
  await act(async () => {
    fireEvent.press(view.getByText("Review"))
  })
  return { view, approved, access, sim }
}

test("Send shows address, network, amount, fee and total before approval, and approves once", async () => {
  const { view, approved, sim } = await approveThrough("25.00")
  expect(view.getByTestId("usdt-send-quote-amount").props.children).toBe("25.00 USDT")
  expect(view.getByTestId("usdt-send-quote-fee").props.children).toBe("1.25 USDT")
  expect(view.getByTestId("usdt-send-quote-total").props.children).toBe("26.25 USDT")
  expect(view.getByTestId("usdt-send-expiry").props.children).toMatch(
    /Quote valid for \d+ s/,
  )
  await act(async () => {
    const button = view.getByText("Approve and send")
    fireEvent.press(button)
    fireEvent.press(button)
  })
  await waitFor(() => expect(approved).toHaveBeenCalledTimes(1))
  expect(await sim.submissions()).toBe(1)
  view.unmount()
})

test("an unexpected approval error directs the user to check Activity", async () => {
  const { view, approved, access } = await approveThrough("4.00")
  jest.spyOn(access.sender, "approve").mockRejectedValue(new Error("connection lost"))
  await act(async () => {
    fireEvent.press(view.getByText("Approve and send"))
  })
  expect(view.getByTestId("usdt-send-error").props.children).toBe(
    "We couldn’t confirm this send. Check Activity before trying again.",
  )
  expect(approved).not.toHaveBeenCalled()
  view.unmount()
})

test("a refused quote shows the reason and nothing is sent", async () => {
  const { view, sim } = await approveThrough("499.00")
  expect(view.getByTestId("usdt-send-error").props.children).toBe(
    "Your Cash balance can’t cover the amount and fee.",
  )
  expect(view.queryByText("Approve and send")).toBeNull()
  expect(await sim.submissions()).toBe(0)
  view.unmount()
})

test("unavailable accounts get no Send form", () => {
  const view = wrap(
    <UsdtSendView
      access={{ state: "unavailable", signedIn: true }}
      address={TO}
      onRetryAccess={jest.fn()}
      onApproved={jest.fn()}
    />,
  )
  expect(view.getByText("USDT sending isn’t available for this account.")).toBeTruthy()
  expect(view.queryByTestId("usdt-send-amount")).toBeNull()
})

test("detail after reopening finds a lost answer's send, and Check again never sends twice", async () => {
  const { access, sim } = readyAccess()
  const q = await access.sender.quote(TO, "7.23")
  const first = await access.sender.approve(q)
  expect(first.kind).toBe("checking")
  const view = wrap(
    <UsdtSendDetailView
      access={access}
      quoteId={q.id}
      hideAmount={false}
      onDone={jest.fn()}
    />,
  )
  await waitFor(() =>
    expect(view.getByTestId("usdt-send-status").props.children).toBe("Pending"),
  )
  expect(view.getByTestId("usdt-send-simulation")).toBeTruthy()
  expect(view.getByTestId("usdt-send-hash").props.children).toBe("None — simulated")
  await act(async () => {
    fireEvent.press(view.getByTestId("usdt-send-check-again"))
  })
  expect(await sim.submissions()).toBe(1)
  view.unmount()
})

test("uncertain and failed sends say so truthfully; hidden balances hide amounts", async () => {
  const { access } = readyAccess()
  const u = await access.sender.quote(TO, "3.99")
  await access.sender.approve(u)
  const uncertain = wrap(
    <UsdtSendDetailView access={access} quoteId={u.id} hideAmount onDone={jest.fn()} />,
  )
  await waitFor(() =>
    expect(uncertain.getByTestId("usdt-send-status").props.children).toBe(
      "Checking status",
    ),
  )
  expect(uncertain.getByTestId("usdt-send-explain").props.children).toMatch(
    /Funds may have moved. Don’t send again/,
  )
  expect(uncertain.getByTestId("usdt-send-amount-value").props.children).toBe("••••")
  uncertain.unmount()

  const f = await access.sender.quote(TO, "5.13")
  await access.sender.approve(f)
  const failed = wrap(
    <UsdtSendDetailView
      access={access}
      quoteId={f.id}
      hideAmount={false}
      onDone={jest.fn()}
    />,
  )
  await waitFor(() =>
    expect(failed.getByTestId("usdt-send-status").props.children).toBe("Failed"),
  )
  expect(failed.queryByTestId("usdt-send-check-again")).toBeNull()
  expect(failed.getByTestId("usdt-send-reason").props.children).toBe(
    "Refused by the provider",
  )
  expect(failed.getByTestId("usdt-send-explain").props.children).toBe(
    "The provider refused this transfer before any funds moved.",
  )
  failed.unmount()
})

test("Activity lists simulated sends in their own labeled section", async () => {
  const { access } = readyAccess()
  await access.sender.approve(await access.sender.quote(TO, "10.00"))
  await access.sender.approve(await access.sender.quote(TO, "5.13"))
  const open = jest.fn()
  const view = wrap(
    <UsdtSendActivityView access={access} hideAmount={false} onOpen={open} />,
  )
  await waitFor(() => expect(view.getByTestId("usdt-send-activity")).toBeTruthy())
  expect(view.getByText("Ethereum USDT sends")).toBeTruthy()
  expect(view.getAllByText("Simulation")).toHaveLength(2)
  expect(view.getByText("-11.25 USDT")).toBeTruthy()
  expect(view.getByText("6.38 USDT")).toBeTruthy() // failed: not shown as money out
  fireEvent.press(view.getAllByText("To 0x5290…9EE7")[0])
  expect(open).toHaveBeenCalledTimes(1)
  view.unmount()
})

test("the form shows the simulation balance and refuses a repeat of an unresolved send", async () => {
  const { view, approved, access, sim } = await approveThrough("19.99")
  await act(async () => {
    fireEvent.press(view.getByText("Approve and send"))
  })
  await waitFor(() => expect(approved).toHaveBeenCalledTimes(1))
  view.unmount()
  const again = wrap(
    <UsdtSendView
      access={{ ...access, capability: await sim.capability() }}
      address={TO}
      onRetryAccess={jest.fn()}
      onApproved={approved}
    />,
  )
  expect(again.getByTestId("usdt-send-sim-balance").props.children).toBe(
    "Simulation balance: 478.76 USDT",
  )
  fireEvent.changeText(again.getByTestId("usdt-send-amount"), "19.99")
  await act(async () => {
    fireEvent.press(again.getByText("Review"))
  })
  await act(async () => {
    fireEvent.press(again.getByText("Approve and send"))
  })
  expect(again.getByTestId("usdt-send-error").props.children).toMatch(
    /still being checked\. Open it in Activity/,
  )
  expect(approved).toHaveBeenCalledTimes(1)
  expect(await sim.submissions()).toBe(1)
  again.unmount()
})

test("x.66: pending, then failed after the provider accepted it; truthful wording", async () => {
  const clock = { t: Date.now() }
  const { access } = readyAccess(() => clock.t)
  const q = await access.sender.quote(TO, "3.66")
  await access.sender.approve(q)
  const pending = wrap(
    <UsdtSendDetailView
      access={access}
      quoteId={q.id}
      hideAmount={false}
      onDone={jest.fn()}
    />,
  )
  await waitFor(() =>
    expect(pending.getByTestId("usdt-send-status").props.children).toBe("Pending"),
  )
  expect(pending.getByTestId("usdt-send-check-again")).toBeTruthy()
  pending.unmount()
  clock.t += 10_000
  const failed = wrap(
    <UsdtSendDetailView
      access={access}
      quoteId={q.id}
      hideAmount={false}
      onDone={jest.fn()}
    />,
  )
  await waitFor(() =>
    expect(failed.getByTestId("usdt-send-status").props.children).toBe("Failed"),
  )
  expect(failed.getByTestId("usdt-send-explain").props.children).toBe(
    "The provider accepted this transfer, then reported that it failed.",
  )
  expect(failed.getByTestId("usdt-send-reason").props.children).toBe(
    "Failed at the provider",
  )
  failed.unmount()
})
