// A settings picker closes once its choice is saved (use-close-on-choice.ts).
import { renderHook } from "@testing-library/react-native"

import { useCloseOnChoice } from "@app/screens/settings-screen/use-close-on-choice"

const mockNavigation = {
  isFocused: jest.fn(() => true),
  canGoBack: jest.fn(() => true),
  goBack: jest.fn(),
}
jest.mock("@react-navigation/native", () => ({
  useNavigation: () => mockNavigation,
}))

const closing = () => renderHook(() => useCloseOnChoice()).result.current

beforeEach(() => {
  jest.clearAllMocks()
  mockNavigation.isFocused.mockReturnValue(true)
  mockNavigation.canGoBack.mockReturnValue(true)
})

it("saves the choice, then goes back", async () => {
  const order: string[] = []
  const save = jest.fn(async () => {
    order.push("saved")
  })
  mockNavigation.goBack.mockImplementation(() => order.push("back"))
  await closing()(save)("dark")
  expect(save).toHaveBeenCalledWith("dark")
  expect(order).toEqual(["saved", "back"])
})

it("stays open when the save throws, and passes the error on", async () => {
  const save = jest.fn().mockRejectedValue(new Error("not saved"))
  await expect(closing()(save)("JMD")).rejects.toThrow("not saved")
  expect(mockNavigation.goBack).not.toHaveBeenCalled()
})

it("does not go back from a picker the user already left", async () => {
  mockNavigation.isFocused.mockReturnValue(false)
  await closing()(jest.fn().mockResolvedValue(undefined))("en")
  expect(mockNavigation.goBack).not.toHaveBeenCalled()
})

it("does not go back when there is nowhere to go", async () => {
  mockNavigation.canGoBack.mockReturnValue(false)
  await closing()(jest.fn().mockResolvedValue(undefined))("en")
  expect(mockNavigation.goBack).not.toHaveBeenCalled()
})

it("stays open when the save says it did nothing", async () => {
  await closing()(jest.fn().mockResolvedValue(false))("es")
  expect(mockNavigation.goBack).not.toHaveBeenCalled()
})
