// The saved places file is large and slow to read: a launch leaves it alone
// unless the daily check is due.
import AsyncStorage from "@react-native-async-storage/async-storage"
import RNFS from "react-native-fs"
import seed from "@app/assets/btc-map/world.json"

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
const saveTime = (checked: number, cursor = seed.cursor) =>
  AsyncStorage.setItem("btc-map-v1:checked", JSON.stringify({ seed: cursor, checked }))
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
    await saveTime(Date.now())
    await load().refreshDirectory()
    expect(RNFS.readFile).not.toHaveBeenCalled()
  })

  it("checks again after an update that brought a new bundled list", async () => {
    await saveTime(Date.now(), "older")
    await load().refreshDirectory()
    expect(RNFS.readFile).toHaveBeenCalledTimes(1)
    // Found unusable, and the time that vouched for it is gone.
    expect(await AsyncStorage.getItem("btc-map-v1:checked")).toBeNull()
  })
})
