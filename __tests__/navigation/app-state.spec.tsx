// The foreground refresh (ENG-488): on a return from the background while
// signed in, Home's two balance queries are fetched again, once per return,
// and a failed fetch is caught rather than left to reject.
import * as React from "react"
import { act, render } from "@testing-library/react-native"
import { AppState, AppStateStatus } from "react-native"

import {
  HomeAuthedDocument,
  WalletOverviewScreenDocument,
  NostrKeyCheckDocument,
} from "../../app/graphql/generated"
import { AppStateWrapper } from "../../app/navigation/app-state"

const mockRefetchQueries = jest.fn()
let mockAuthed = true

jest.mock("@apollo/client", () => ({
  ...jest.requireActual("@apollo/client"),
  useApolloClient: () => ({ refetchQueries: mockRefetchQueries }),
}))
jest.mock("@app/graphql/is-authed-context", () => ({
  useIsAuthed: () => mockAuthed,
}))
jest.mock("@app/utils/analytics", () => ({
  logEnterBackground: jest.fn(),
  logEnterForeground: jest.fn(),
}))

let listener: ((state: AppStateStatus) => Promise<void> | void) | undefined
let warn: jest.SpyInstance

/** Mounts the wrapper as the app starts: in the foreground. */
const mount = () => {
  AppState.currentState = "active"
  render(<AppStateWrapper />)
}

/** Feeds the app state changes to the wrapper in order. */
const go = (...states: AppStateStatus[]): Promise<void> =>
  states.reduce<Promise<void>>(
    (previous: Promise<void>, state: AppStateStatus) =>
      previous.then(async () => {
        await act(async () => {
          await listener?.(state)
        })
      }),
    Promise.resolve(),
  )

beforeEach(() => {
  jest.clearAllMocks()
  mockAuthed = true
  listener = undefined
  mockRefetchQueries.mockImplementation(() => Promise.resolve([]))
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(
      (_type: string, handler: (state: AppStateStatus) => Promise<void> | void) => {
        listener = handler
        return { remove: jest.fn() }
      },
    )
  warn = jest.spyOn(console, "warn").mockImplementation(() => undefined)
  jest.spyOn(console, "info").mockImplementation(() => undefined)
})

afterEach(() => {
  jest.restoreAllMocks()
})

describe("the foreground refresh (ENG-488)", () => {
  it("refetches Home and the chat key check once on background to active while signed in", async () => {
    mount()
    await go("background", "active")
    expect(mockRefetchQueries).toHaveBeenCalledTimes(1)
    expect(mockRefetchQueries).toHaveBeenCalledWith({
      include: [HomeAuthedDocument, WalletOverviewScreenDocument, NostrKeyCheckDocument],
    })
  })

  it("refetches once on the iOS sequence active, inactive, background, active", async () => {
    mount()
    await go("inactive", "background", "active")
    expect(mockRefetchQueries).toHaveBeenCalledTimes(1)
  })

  it("refetches once for each return to the foreground", async () => {
    mount()
    await go("background", "active", "background", "active")
    expect(mockRefetchQueries).toHaveBeenCalledTimes(2)
  })

  it("does not refetch when Control Center or a prompt only makes the app inactive", async () => {
    mount()
    await go("inactive", "active")
    expect(mockRefetchQueries).not.toHaveBeenCalled()
  })

  it("does not refetch when signed out", async () => {
    mockAuthed = false
    mount()
    await go("background", "active")
    expect(mockRefetchQueries).not.toHaveBeenCalled()
  })

  it("catches a failed refetch instead of rejecting out of the handler", async () => {
    mockRefetchQueries.mockImplementation(() => Promise.reject(new Error("offline")))
    mount()
    await go("background")
    let result: Promise<void> | void = undefined
    await act(async () => {
      result = listener?.("active")
      await result
    })
    await expect(Promise.resolve(result)).resolves.toBeUndefined()
    expect(mockRefetchQueries).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith("Foreground refetch failed", expect.any(Error))
  })
})
