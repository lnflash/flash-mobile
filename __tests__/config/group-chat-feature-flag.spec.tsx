/**
 * groupChatEnabled: off by default, and only Remote Config turns it on. The
 * Local instance and a test build, which force some other flags on, leave it
 * alone.
 */
import * as React from "react"
import { Text } from "react-native"
import { act, render } from "@testing-library/react-native"
import { getRemoteConfig } from "@react-native-firebase/remote-config"

import {
  FeatureFlagContextProvider,
  useFeatureFlags,
} from "../../app/config/feature-flags-context"

let mockGaloyInstanceId = "Main"
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { id: mockGaloyInstanceId } } }),
}))

// Signed in, so the provider renders at once instead of waiting on the gate.
jest.mock("@app/graphql/level-context", () => ({
  useLevel: () => ({ currentLevel: "ONE" }),
}))

const remoteConfig = getRemoteConfig() as unknown as {
  setDefaults: jest.Mock
  fetchAndActivate: jest.Mock
  getValue: jest.Mock
}

// Captured before any test clears the mocks: setDefaults runs once, when the
// module is imported.
const registeredDefaults = remoteConfig.setDefaults.mock.calls[0]?.[0]

// What RN Firebase's JS cache holds; undefined is a key it does not hold yet.
let active: Record<string, boolean | undefined> = {}

const Flags = () => {
  const { groupChatEnabled, cardOrderEnabled, bridgeTopupEnabled } = useFeatureFlags()
  return (
    <Text testID="flags">
      {JSON.stringify({ groupChatEnabled, cardOrderEnabled, bridgeTopupEnabled })}
    </Text>
  )
}

const renderFlags = async () => {
  const screen = render(
    <FeatureFlagContextProvider>
      <Flags />
    </FeatureFlagContextProvider>,
  )
  await act(async () => {})
  return JSON.parse(screen.getByTestId("flags").props.children)
}

type Dev = { __DEV__: boolean }
const dev = globalThis as unknown as Dev
const wasDev = dev.__DEV__

beforeEach(() => {
  mockGaloyInstanceId = "Main"
  dev.__DEV__ = false
  active = {}
  remoteConfig.fetchAndActivate.mockReset()
  remoteConfig.fetchAndActivate.mockResolvedValue(true)
  remoteConfig.getValue.mockReset()
  remoteConfig.getValue.mockImplementation((key: string) => ({
    asBoolean: () => active[key] ?? false,
    getSource: () => (active[key] === undefined ? "static" : "remote"),
  }))
})

afterEach(() => {
  dev.__DEV__ = wasDev
})

describe("groupChatEnabled", () => {
  it("is registered as a Remote Config default, off", () => {
    expect(registeredDefaults).toEqual(
      expect.objectContaining({ groupChatEnabled: false }),
    )
  })

  it("is off when nothing has been fetched", async () => {
    expect((await renderFlags()).groupChatEnabled).toBe(false)
  })

  it("follows Remote Config once it turns it on", async () => {
    active = { groupChatEnabled: true }

    expect((await renderFlags()).groupChatEnabled).toBe(true)
  })

  it("stays off on the Local instance, which forces older flags on", async () => {
    mockGaloyInstanceId = "Local"

    const flags = await renderFlags()

    expect(flags.bridgeTopupEnabled).toBe(true)
    expect(flags.groupChatEnabled).toBe(false)
  })

  it("stays off in a test build, which turns the card order on", async () => {
    dev.__DEV__ = true

    const flags = await renderFlags()

    expect(flags.cardOrderEnabled).toBe(true)
    expect(flags.groupChatEnabled).toBe(false)
  })
})
