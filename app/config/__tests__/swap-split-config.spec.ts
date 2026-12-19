import { getRemoteConfig } from "@react-native-firebase/remote-config"

import {
  readSwapArrivalTimeoutMs,
  readSwapSplitSettings,
  SWAP_SPLIT_DEFAULTS,
} from "../swap-split-config"

type Stored = { source: "remote" | "static" | "default"; value: string }

const values: Record<string, Stored> = {}

const mockGetValue = getRemoteConfig().getValue as jest.Mock

const set = (key: string, value: string, source: Stored["source"] = "remote") => {
  values[key] = { source, value }
}

beforeEach(() => {
  for (const key of Object.keys(values)) delete values[key]
  mockGetValue.mockImplementation((key: string) => {
    const stored = values[key] ?? { source: "static", value: "" }
    return {
      getSource: () => stored.source,
      asBoolean: () => stored.value === "true",
      asNumber: () => Number(stored.value),
      asString: () => stored.value,
    }
  })
})

describe("readSwapSplitSettings", () => {
  it("is off, US$100 a part and ten parts when Remote Config has never supplied a value", () => {
    expect(readSwapSplitSettings()).toEqual({
      enabled: false,
      partCents: 10_000,
      maxParts: 10,
    })
  })

  it("takes the switch, the part size in dollars and the part limit from Remote Config", () => {
    set("swapSplitEnabled", "true")
    set("swapSplitPartUsd", "50")
    set("swapSplitMaxParts", "6")

    expect(readSwapSplitSettings()).toEqual({
      enabled: true,
      partCents: 5_000,
      maxParts: 6,
    })
  })

  it("keeps the default for a number outside the bounds or not a number at all", () => {
    set("swapSplitEnabled", "true")

    for (const bad of ["0", "1", "-20", "1000000", "abc", ""]) {
      set("swapSplitPartUsd", bad)
      expect(readSwapSplitSettings().partCents).toBe(SWAP_SPLIT_DEFAULTS.partUsd * 100)
    }
    for (const bad of ["0", "1", "500", "abc"]) {
      set("swapSplitMaxParts", bad)
      expect(readSwapSplitSettings().maxParts).toBe(SWAP_SPLIT_DEFAULTS.maxParts)
    }
  })

  it("stays on the defaults when Remote Config itself throws", () => {
    mockGetValue.mockImplementation(() => {
      throw new Error("remote config unavailable")
    })

    expect(readSwapSplitSettings()).toEqual({
      enabled: false,
      partCents: 10_000,
      maxParts: 10,
    })
    expect(readSwapArrivalTimeoutMs()).toBe(180_000)
  })
})

describe("readSwapArrivalTimeoutMs", () => {
  it("waits three minutes by default and takes seconds from Remote Config", () => {
    expect(readSwapArrivalTimeoutMs()).toBe(180_000)
    set("swapArrivalTimeoutSeconds", "240")
    expect(readSwapArrivalTimeoutMs()).toBe(240_000)
  })

  it("ignores a wait too short to tell a healthy payment from a lost one", () => {
    set("swapArrivalTimeoutSeconds", "5")
    expect(readSwapArrivalTimeoutMs()).toBe(180_000)
  })
})
