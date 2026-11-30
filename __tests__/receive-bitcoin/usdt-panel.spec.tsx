import React from "react"
import { AppState, Share } from "react-native"
import Clipboard from "@react-native-clipboard/clipboard"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render, fireEvent, waitFor, act } from "@testing-library/react-native"
import type { Entry, Receiver, Receipt } from "@app/screens/usdt-receive/usdt-engine"
import { UsdtReceivePanel } from "@app/screens/usdt-receive/usdt-receive-panel"

jest.mock("@react-navigation/native", () => ({ useIsFocused: () => true }))
jest.mock("@app/components/screen", () => ({
  Screen: jest.requireActual("react-native").View,
}))
jest.mock("@react-native-clipboard/clipboard", () => ({ setString: jest.fn() }))
jest.mock("react-native-qrcode-svg", () => {
  const React = jest.requireActual<typeof import("react")>("react")
  const { View } = jest.requireActual<typeof import("react-native")>("react-native")
  return function FixtureQR({ value }: { value: string }) {
    return React.createElement(View, { testID: "qr", accessibilityLabel: value })
  }
})
function renderReceipt(readOnly = false, hideAmount = false) {
  const receipt: Receipt = {
    id: "b".repeat(64),
    recipientWalletId: "wallet",
    amountMinor: 125,
    address: "0x2222222222222222222222222222222222222222",
    network: "ETHEREUM",
    status: "AWAITING_PAYMENT",
  }
  const saved: Entry = {
    requestId: "a".repeat(64),
    wallet: "wallet",
    amountMinor: 125,
    receipt,
  }
  const receiver: Receiver = {
    restore: jest.fn(async () => ({ ...saved })),
    create: jest.fn(),
    newRequest: jest.fn(),
    refresh: jest.fn(async () => ({ ...saved })),
    follow: jest.fn(async () => ({ ...saved, following: true })),
  }
  const follow = jest.fn(async () => undefined)
  const view = render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <UsdtReceivePanel
        receiver={receiver}
        hideAmount={hideAmount}
        onFollow={follow}
        onStop={jest.fn()}
        readOnly={readOnly}
      />
    </ThemeProvider>,
  )
  return { view, receipt, follow, saved, receiver }
}

beforeEach(() => {
  Object.defineProperty(AppState, "currentState", {
    configurable: true,
    writable: true,
    value: "active",
  })
})
test("the payable QR identifies Ethereum USDT, and both address actions use the receiving address", async () => {
  const share = jest
    .spyOn(Share, "share")
    .mockResolvedValue({ action: Share.dismissedAction })
  const { view, receipt } = renderReceipt()
  await view.findByText("Awaiting payment")
  expect(view.getByTestId("qr").props.accessibilityLabel).toMatch(
    /@1\/transfer\?address=.*&uint256=1250000$/,
  )
  fireEvent.press(view.getByLabelText("Copy address"))
  expect(Clipboard.setString).toHaveBeenCalledWith(receipt.address)
  await act(async () => {
    fireEvent.press(view.getByLabelText("Share address"))
  })
  await waitFor(() => expect(share).toHaveBeenCalledWith({ message: receipt.address }))
  view.unmount()
})
test("the receipt follows the same payment after returning to the foreground", async () => {
  const add = jest.spyOn(AppState, "addEventListener")
  const { view, receipt, follow, saved } = renderReceipt(true)
  await view.findByText("Awaiting payment")
  expect(view.queryByTestId("qr")).toBeNull()
  await act(async () => {
    fireEvent.press(view.getByLabelText("Follow on lock screen"))
  })
  await waitFor(() => expect(follow).toHaveBeenCalledWith(receipt, false, true))
  const listeners = add.mock.calls
    .filter(([event]) => event === "change")
    .map(([, listen]) => listen)
  expect(listeners.length).toBeGreaterThan(0)
  for (const [status, label] of [
    ["DETECTED", "Payment detected"],
    ["PAID", "Paid"],
  ] as const) {
    saved.receipt = { ...receipt, status }
    await act(async () => {
      for (const listen of listeners) listen("active")
    })
    await view.findByText(label)
    expect(view.getByText("1.25 USDT")).toBeTruthy()
    expect(view.getByText("Flash wallet")).toBeTruthy()
    expect(view.getByText(status === "PAID" ? "Credited" : "Pending")).toBeTruthy()
    expect(view.queryByTestId("qr")).toBeNull()
  }
  view.unmount()
  add.mockRestore()
})

test("the credited receipt respects hidden amounts", async () => {
  const { view, receipt, saved } = renderReceipt(true, true)
  saved.receipt = { ...receipt, status: "PAID" }
  await view.findByText("Paid")
  expect(view.getByText("••••")).toBeTruthy()
  expect(view.queryByText("1.25 USDT")).toBeNull()
  expect(view.getByText("Credited")).toBeTruthy()
  view.unmount()
})
