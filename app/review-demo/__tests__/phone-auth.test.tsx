import { act, renderHook, waitFor } from "@testing-library/react-native"
import { useRequestPhoneCodeLogin } from "../../screens/phone-auth-screen/request-phone-code-login"
import { onDemoEntry } from "../session"
import { PhoneCodeChannelType } from "@app/graphql/generated"
const mockCaptcha = jest.fn(),
  mockRequest = jest.fn()
jest.mock("@app/hooks", () => ({
  useAppConfig: () => ({ appConfig: { galoyInstance: { name: "Main" } } }),
  useGeetestCaptcha: () => ({ registerCaptcha: mockCaptcha }),
}))
jest.mock("@app/graphql/generated", () => ({
  PhoneCodeChannelType: { Sms: "SMS", Whatsapp: "WHATSAPP" },
  useCaptchaRequestAuthCodeMutation: () => [mockRequest],
  useSupportedCountriesQuery: () => ({
    data: {
      globals: {
        supportedCountries: [
          { id: "JM", supportedAuthChannels: ["SMS"] },
          { id: "US", supportedAuthChannels: ["SMS"] },
        ],
      },
    },
  }),
}))
jest.mock("@app/utils/analytics", () => ({ logRequestAuthCode: jest.fn() }))
// eslint-disable-next-line camelcase -- the country lookup returns this wire-format field
jest.mock("axios", () => jest.fn(async () => ({ data: { country_code: "JM" } })))
it("uses only the local demo for the reserved number and keeps normal auth for another number", async () => {
  const enter = jest.fn(),
    off = onDemoEntry(enter)
  try {
    const { result } = renderHook(() => useRequestPhoneCodeLogin())
    await waitFor(() => expect(result.current.phoneInputInfo?.countryCode).toBe("JM"))
    act(() => result.current.setPhoneNumber("+18765550110"))
    act(() => result.current.submitPhoneNumber(PhoneCodeChannelType.Sms))
    expect(enter).toHaveBeenCalledTimes(1)
    expect(enter).toHaveBeenCalledWith("code")
    expect(mockCaptcha).not.toHaveBeenCalled()
    expect(mockRequest).not.toHaveBeenCalled()
    act(() => result.current.setPhoneNumber("+14155550119"))
    act(() => result.current.submitPhoneNumber(PhoneCodeChannelType.Sms))
    expect(enter).toHaveBeenCalledTimes(1)
    expect(mockCaptcha).toHaveBeenCalledTimes(1)
    expect(result.current.status).toBe("CompletingCaptcha")
  } finally {
    off()
  }
})
