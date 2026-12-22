// The saved places file is large and slow to read: a launch leaves it alone
// unless the daily check is due.
import AsyncStorage from "@react-native-async-storage/async-storage"
import RNFS from "react-native-fs"

jest.mock("react-native-fs", () => ({
  __esModule: true,
  default: {
    DocumentDirectoryPath: "/docs",
    readFile: jest.fn().mockRejectedValue(new Error("none")),
    writeFile: jest.fn(),
    mkdir: jest.fn(),
  },
}))
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: {
    fetch: async () => ({ isConnected: false }),
    addEventListener: () => () => undefined,
  },
}))
const load = () =>
  jest.requireActual<typeof import("@app/components/map-screen/world-directory")>(
    "@app/components/map-screen/world-directory",
  )

describe("refreshDirectory", () => {
  beforeEach(async () => {
    jest.clearAllMocks()
    await AsyncStorage.clear()
    await AsyncStorage.setItem("btc-map-v1:slot", "0")
  })

  it("does not read the file when it was checked today", async () => {
    await AsyncStorage.setItem("btc-map-v1:checked", String(Date.now()))
    await load().refreshDirectory()
    expect(RNFS.readFile).not.toHaveBeenCalled()
  })

  it("reads it when the check is due", async () => {
    await AsyncStorage.setItem("btc-map-v1:checked", "0")
    await load().refreshDirectory()
    expect(RNFS.readFile).toHaveBeenCalledTimes(1)
  })
})
