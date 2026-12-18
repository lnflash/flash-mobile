// S3: the eCash Card order follows the build, not the selected instance.
// A test build is __DEV__ or a bundle made with ASSISTANT_DEV_LINK=true;
// a store build is neither (scripts/ci/check-store-env.sh refuses the key).
let mockDevLink: string | undefined
jest.mock("@env", () => ({
  get ASSISTANT_DEV_LINK() {
    return mockDevLink
  },
}))

jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { id: "Main" } } }),
}))
jest.mock("@app/graphql/level-context", () => ({
  useLevel: () => ({ currentLevel: "ONE" }),
}))

import { isTestBuild } from "@app/config/assistant-dev-override"
import { cardOrderEnabledFor } from "@app/config/feature-flags-context"

type Dev = { __DEV__: boolean }
const setDev = (value: boolean) => {
  ;(globalThis as unknown as Dev).__DEV__ = value
}
const wasDev = (globalThis as unknown as Dev).__DEV__

afterEach(() => {
  setDev(wasDev)
  mockDevLink = undefined
})

describe("isTestBuild", () => {
  it("is false in a store build: __DEV__ false and no ASSISTANT_DEV_LINK", () => {
    setDev(false)
    expect(isTestBuild()).toBe(false)
  })

  it("is true in a Debug or e2e build (__DEV__)", () => {
    setDev(true)
    expect(isTestBuild()).toBe(true)
  })

  it("is true in a test phone's production-mode bundle with ASSISTANT_DEV_LINK=true", () => {
    setDev(false)
    mockDevLink = "true"
    expect(isTestBuild()).toBe(true)
  })
})

describe("cardOrderEnabledFor", () => {
  it("a store build shows the order only when Remote Config turns it on", () => {
    expect(cardOrderEnabledFor({ remote: false, testBuild: false })).toBe(false)
    expect(cardOrderEnabledFor({ remote: true, testBuild: false })).toBe(true)
  })

  it("a test build always shows it", () => {
    expect(cardOrderEnabledFor({ remote: false, testBuild: true })).toBe(true)
  })

  it("takes no instance: switching to Test or Staging changes nothing", () => {
    expect(cardOrderEnabledFor).toHaveLength(1)
    expect(
      cardOrderEnabledFor({
        remote: false,
        testBuild: false,
        instance: "Staging",
      } as never),
    ).toBe(false)
  })
})
