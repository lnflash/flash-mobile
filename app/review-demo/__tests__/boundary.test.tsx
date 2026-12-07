import React from "react"
import { Text } from "react-native"
import { act, render, waitFor } from "@testing-library/react-native"
import { ReviewBoundary } from "../boundary"
import { openReviewWallet } from "../session"
import { DEMO_STORE, fresh } from "../book"
const mockHide = jest.fn(async () => undefined)
jest.mock("react-native-bootsplash", () => ({ hide: () => mockHide() }))
const mockKv = new Map<string, string>()
let mockReadFails = false
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: async (k: string) => {
    if (mockReadFails) throw new Error("storage unavailable")
    return mockKv.get(k) ?? null
  },
  setItem: async (k: string, v: string) => {
    mockKv.set(k, v)
  },
  removeItem: async (k: string) => {
    mockKv.delete(k)
  },
}))
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: jest.requireActual("react-native").View,
  SafeAreaView: jest.requireActual("react-native").View,
}))
jest.mock("@app/components/style-guide/flash-logo", () => ({ FlashLogo: () => null }))
jest.mock("../wallet", () => ({ DemoWallet: () => <Text>Sample home</Text> }))
jest.mock("../controls", () => {
  const native = jest.requireActual("react-native")
  return {
    colors: () => ({}),
    Txt: native.Text,
    Field: native.TextInput,
    Action: ({
      label,
      id,
      onPress,
    }: {
      label: string
      id: string
      onPress: () => void
    }) => (
      <native.Text testID={id} onPress={onPress}>
        {label}
      </native.Text>
    ),
  }
})
beforeEach(() => {
  mockKv.clear()
  mockReadFails = false
})
it("opens the live wallet when storage cannot be read", async () => {
  mockReadFails = true
  const view = render(<ReviewBoundary>{() => <Text>Live</Text>}</ReviewBoundary>)
  await view.findByText("Live")
  expect(view.queryByText(/could not be opened/)).toBeNull()
})
it("still reports a saved demo that cannot be parsed", async () => {
  mockKv.set(DEMO_STORE, "{not json")
  const view = render(<ReviewBoundary>{() => <Text>Live</Text>}</ReviewBoundary>)
  await view.findByText(/could not be opened/)
  expect(view.queryByText("Live")).toBeNull()
})
it("relaunches a valid saved demo without mounting the live wallet at all", async () => {
  mockKv.set(DEMO_STORE, JSON.stringify(fresh(10)))
  const live = jest.fn(() => <Text>Live</Text>)
  const view = render(<ReviewBoundary>{live}</ReviewBoundary>)
  await view.findByText("Sample home")
  expect(live).not.toHaveBeenCalled()
  expect(mockHide).toHaveBeenCalled()
})
it("rejects wrong credentials and writes only the demo record", async () => {
  mockKv.set("customer.example", "private")
  const view = render(<ReviewBoundary>{() => <Text>Live</Text>}</ReviewBoundary>)
  await view.findByText("Live")
  await expect(openReviewWallet("+18765550111", "000000")).resolves.toBe(false)
  await expect(openReviewWallet("+18765550110", "111111")).resolves.toBe(false)
  expect(mockKv.has(DEMO_STORE)).toBe(false)
  await act(async () => {
    expect(await openReviewWallet("+18765550110", "000000")).toBe(true)
  })
  await waitFor(() => expect(view.getByText("Sample home")).toBeTruthy())
  expect(Array.from(mockKv.keys()).sort()).toEqual(
    ["customer.example", DEMO_STORE].sort(),
  )
  expect(mockKv.get("customer.example")).toBe("private")
})
