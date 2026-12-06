import React from "react"
import { Text } from "react-native"
import { act, fireEvent, render, waitFor } from "@testing-library/react-native"
import { ReviewBoundary } from "../boundary"
import { enterDemo } from "../session"
import { DEMO_STORE, fresh } from "../book"
const mockHide = jest.fn(async () => undefined)
jest.mock("react-native-bootsplash", () => ({ hide: () => mockHide() }))
const mockKv = new Map<string, string>()
jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: async (k: string) => mockKv.get(k) ?? null,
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
beforeEach(() => mockKv.clear())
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
  act(() => enterDemo())
  fireEvent.changeText(view.getByTestId("review-phone"), "+18765550111")
  fireEvent.press(view.getByTestId("review-phone-next"))
  expect(view.getByText("Use the demo number +1 876-555-0110.")).toBeTruthy()
  fireEvent.changeText(view.getByTestId("review-phone"), "+18765550110")
  fireEvent.press(view.getByTestId("review-phone-next"))
  fireEvent.changeText(view.getByTestId("review-code"), "111111")
  fireEvent.press(view.getByTestId("review-sign-in"))
  expect(view.getByText("Incorrect demo code.")).toBeTruthy()
  expect(mockKv.has(DEMO_STORE)).toBe(false)
  fireEvent.changeText(view.getByTestId("review-code"), "000000")
  fireEvent.press(view.getByTestId("review-sign-in"))
  await waitFor(() => expect(view.getByText("Sample home")).toBeTruthy())
  expect(Array.from(mockKv.keys()).sort()).toEqual(
    ["customer.example", DEMO_STORE].sort(),
  )
  expect(mockKv.get("customer.example")).toBe("private")
})
