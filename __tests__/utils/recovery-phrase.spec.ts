import { hasUnsavedRecoveryPhrase } from "@app/utils/recovery-phrase"

const mockGet = jest.fn()
jest.mock("react-native-keychain", () => ({
  getInternetCredentials: () => mockGet(),
}))

describe("hasUnsavedRecoveryPhrase", () => {
  it("is true for a phrase on the phone that was never confirmed", async () => {
    mockGet.mockResolvedValue({ password: "phrase" })
    expect(await hasUnsavedRecoveryPhrase(false)).toBe(true)
    expect(await hasUnsavedRecoveryPhrase()).toBe(true)
  })

  it("is false once backed up, or with no phrase on the phone", async () => {
    mockGet.mockResolvedValue({ password: "phrase" })
    expect(await hasUnsavedRecoveryPhrase(true)).toBe(false)
    mockGet.mockResolvedValue(false)
    expect(await hasUnsavedRecoveryPhrase(false)).toBe(false)
  })

  it("is true when the keychain cannot be read", async () => {
    mockGet.mockRejectedValue(new Error("locked"))
    expect(await hasUnsavedRecoveryPhrase(false)).toBe(true)
  })
})
