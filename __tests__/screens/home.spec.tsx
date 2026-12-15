import React from "react"
import Clipboard from "@react-native-clipboard/clipboard"
import { act, fireEvent, render, screen } from "@testing-library/react-native"

import { HomeAuthedDocument } from "../../app/graphql/generated"
import mocks from "../../app/graphql/mocks"
import { HomeScreen } from "../../app/screens/home-screen"
import { toastShow } from "../../app/utils/toast"
import { ContextForScreen } from "./helper"

jest.mock("@app/utils/toast", () => ({ toastShow: jest.fn() }))

// The shared mocks with Home's own query (homeAuthed) answering this username.
const homeWithUsername = (username: string | null): typeof mocks =>
  mocks.map((mock) => {
    if (mock.request.query !== HomeAuthedDocument) return mock
    const { data } = mock.result as unknown as { data: { me: Record<string, unknown> } }
    return { ...mock, result: { data: { ...data, me: { ...data.me, username } } } }
  }) as unknown as typeof mocks

const tick = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

// Lets the mocked queries answer and Home draw what they return.
const settle = async () => {
  await act(tick)
  await act(tick)
  await act(tick)
}

it("HomeAuthed", async () => {
  render(
    <ContextForScreen>
      <HomeScreen />
    </ContextForScreen>,
  )
  await act(async () => {})
})

describe("the username under the logo, from Home's own query (ENG-933)", () => {
  afterEach(() => jest.restoreAllMocks())

  it("shows @username from homeAuthed, and a tap copies its Lightning address", async () => {
    const setString = jest
      .spyOn(Clipboard, "setString")
      .mockImplementation(() => undefined)
    render(
      <ContextForScreen mocks={homeWithUsername("cayman")}>
        <HomeScreen />
      </ContextForScreen>,
    )
    await settle()
    expect(screen.getByText("@cayman")).toBeTruthy()
    ;(toastShow as jest.Mock).mockClear()
    fireEvent.press(screen.getByTestId("home-username"))
    expect(setString).toHaveBeenCalledTimes(1)
    expect(setString).toHaveBeenCalledWith("cayman@flashapp.me")
    expect(toastShow).toHaveBeenCalledTimes(1)
  })

  it("shows nothing when homeAuthed has no username", async () => {
    render(
      <ContextForScreen mocks={homeWithUsername(null)}>
        <HomeScreen />
      </ContextForScreen>,
    )
    await settle()
    expect(screen.queryByTestId("home-username")).toBeNull()
    expect(screen.queryByTestId("home-logo-box")).toBeNull()
    expect(screen.queryAllByText(/^@/)).toHaveLength(0)
  })
})

// The one-time "Cash Wallet Updated" sheet came back on every sign-in, since
// signing out resets the stored flag that hid it. It is gone for good: no
// sheet on Home, no query that decided it, no strings for it.
describe("signing in to Home shows no Cash Wallet upgraded notice", () => {
  it("draws Home without the notice, its query or its strings", async () => {
    render(
      <ContextForScreen mocks={homeWithUsername("cayman")}>
        <HomeScreen />
      </ContextForScreen>,
    )
    await settle()
    expect(screen.getByText("@cayman")).toBeTruthy()
    expect(screen.queryByText("Cash Wallet Updated")).toBeNull()
    expect(screen.queryByText(/automatically upgraded/)).toBeNull()
    expect(screen.queryByText("Got it")).toBeNull()

    const generated = jest.requireActual("../../app/graphql/generated")
    expect(generated).not.toHaveProperty("useCashWalletCutoverQuery")
    expect(generated).not.toHaveProperty("CashWalletCutoverDocument")
    const en = jest.requireActual("../../app/i18n/en").default
    expect(en).not.toHaveProperty("CashWalletCutover")
    const topupFlow = jest.requireActual("../../app/components/topup-cashout-flow")
    expect(topupFlow).not.toHaveProperty("CashWalletCutoverModal")
  })
})
