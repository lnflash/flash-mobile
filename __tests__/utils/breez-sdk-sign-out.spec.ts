/**
 * Signing out takes the Bitcoin wallet off the phone even with no network: the
 * recovery phrase goes first, an SDK that fails or hangs on disconnect stops
 * nothing, and a start still connecting does not come back afterwards.
 * Each case loads a fresh spark.ts, whose SDK instance is module state.
 */
type SparkModule = typeof import("@app/utils/breez-sdk/spark")

const mockResetCredentials = jest.fn()
const mockGetCredentials = jest.fn()
const mockSetCredentials = jest.fn()
const mockDisconnect = jest.fn()
const mockSdk = { disconnect: mockDisconnect }
let mockBuild: () => Promise<unknown>

jest.mock("react-native-keychain", () => ({
  getInternetCredentials: () => mockGetCredentials(),
  setInternetCredentials: (...args: unknown[]) => mockSetCredentials(...args),
  resetInternetCredentials: (...args: unknown[]) => mockResetCredentials(...args),
}))
jest.mock("@breeztech/breez-sdk-spark-react-native", () => ({
  defaultConfig: () => ({}),
  initLogging: jest.fn(),
  MaxFee: { NetworkRecommended: class {} },
  Network: { Mainnet: 0 },
  PaymentStatus: { Completed: 0, Pending: 1, Failed: 2 },
  Seed: { Mnemonic: class {} },
  SdkBuilder: class {
    withDefaultStorage = () => Promise.resolve()
    build = () => mockBuild()
  },
}))

const load = (): SparkModule => {
  let spark: SparkModule | undefined
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    spark = require("@app/utils/breez-sdk/spark")
  })
  if (!spark) throw new Error("spark.ts did not load")
  return spark
}

beforeEach(() => {
  jest.clearAllMocks()
  mockBuild = () => Promise.resolve(mockSdk)
  mockResetCredentials.mockResolvedValue(undefined)
  mockGetCredentials.mockResolvedValue({ password: "phrase" })
  mockDisconnect.mockResolvedValue(undefined)
})

afterEach(() => {
  jest.useRealTimers()
})

it("deletes the recovery phrase before it disconnects", async () => {
  const order: string[] = []
  mockResetCredentials.mockImplementation(async () => order.push("phrase"))
  mockDisconnect.mockImplementation(async () => order.push("disconnect"))
  const spark = load()
  await spark.initializeBreezSDK()
  await spark.disconnectToSDK()
  expect(order).toEqual(["phrase", "disconnect"])
  expect(() => spark.getSDKInstance()).toThrow()
})

const badDisconnects: [string, () => Promise<unknown>][] = [
  ["fails", () => Promise.reject(new Error("offline"))],
  [
    "hangs",
    () =>
      new Promise(() => {
        // Never settles.
      }),
  ],
]
badDisconnects.forEach(([name, disconnect]) =>
  it(`finishes when disconnect ${name}`, async () => {
    const spark = load()
    await spark.initializeBreezSDK()
    jest.useFakeTimers()
    mockDisconnect.mockImplementation(disconnect)
    const done = spark.disconnectToSDK()
    await jest.advanceTimersByTimeAsync(3000)
    await done
    expect(mockResetCredentials).toHaveBeenCalledWith({ server: "mnemonic_key" })
    expect(spark.breezSDKInitialized).toBe(false)
  }),
)

it("drops a start that was still connecting", async () => {
  let finishBuild: (sdk: unknown) => void = () => undefined
  mockBuild = () =>
    new Promise((resolve) => {
      finishBuild = resolve
    })
  const spark = load()
  const starting = spark.initializeBreezSDK()
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  await spark.disconnectToSDK()
  finishBuild(mockSdk)

  expect(await starting).toBe(false)
  expect(mockDisconnect).toHaveBeenCalledTimes(1)
  expect(spark.breezSDKInitialized).toBe(false)
  expect(() => spark.getSDKInstance()).toThrow()

  // The next account's wallet starts as usual.
  mockBuild = () => Promise.resolve(mockSdk)
  expect(await spark.initializeBreezSDK()).toBe(true)
})

it("a start that finds no phrase after sign-out stores none", async () => {
  let readPhrase: (none: false) => void = () => undefined
  mockGetCredentials.mockReturnValueOnce(
    new Promise((resolve) => {
      readPhrase = resolve
    }),
  )
  const spark = load()
  const starting = spark.initializeBreezSDK()
  await new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
  await spark.disconnectToSDK()
  jest.useFakeTimers()
  readPhrase(false)
  await jest.advanceTimersByTimeAsync(5000)

  expect(await starting).toBe(false)
  expect(mockSetCredentials).not.toHaveBeenCalled()
})
