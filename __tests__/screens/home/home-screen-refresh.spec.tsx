// Home's refreshes reach the query the balance card reads (ENG-488): a pull to
// refresh and the silent refresh on reconnect both fetch WalletOverviewScreen
// again, and a failed fetch stays silent.
import React from "react"
import { RefreshControl } from "react-native"
import { ApolloClient } from "@apollo/client"
import { act, render, screen } from "@testing-library/react-native"

import { WalletOverviewScreenDocument } from "../../../app/graphql/generated"
import { HomeScreen } from "../../../app/screens/home-screen"
import { ContextForScreen } from "../helper"

let mockJustReconnected = false

jest.mock("@app/hooks", () => ({
  ...jest.requireActual("@app/hooks"),
  useConnectivity: () => ({ isOffline: false, justReconnected: mockJustReconnected }),
}))

const balanceRefetch = { include: [WalletOverviewScreenDocument] }

let refetchQueries: jest.SpyInstance

const renderHome = async () => {
  render(
    <ContextForScreen>
      <HomeScreen />
    </ContextForScreen>,
  )
  await act(async () => {})
}

beforeEach(() => {
  mockJustReconnected = false
  refetchQueries = jest
    .spyOn(ApolloClient.prototype, "refetchQueries")
    .mockImplementation(() =>
      Object.assign(Promise.resolve([]), { queries: [], results: [] }),
    )
})

afterEach(() => jest.restoreAllMocks())

describe("Home's refreshes reach the balance card's query (ENG-488)", () => {
  it("refetches the balance on a pull to refresh", async () => {
    await renderHome()
    expect(refetchQueries).not.toHaveBeenCalledWith(balanceRefetch)
    await act(async () => {
      screen.UNSAFE_getByType(RefreshControl).props.onRefresh()
    })
    expect(refetchQueries).toHaveBeenCalledWith(balanceRefetch)
  })

  it("refetches the balance silently when the connection comes back", async () => {
    mockJustReconnected = true
    await renderHome()
    expect(refetchQueries).toHaveBeenCalledWith(balanceRefetch)
  })

  it("keeps a failed balance refetch silent", async () => {
    refetchQueries.mockImplementation(() =>
      Object.assign(Promise.reject(new Error("offline")), { queries: [], results: [] }),
    )
    mockJustReconnected = true
    await renderHome()
    await act(async () => {
      screen.UNSAFE_getByType(RefreshControl).props.onRefresh()
    })
    expect(refetchQueries).toHaveBeenCalledWith(balanceRefetch)
    expect(screen.getByTestId("home-balance")).toBeTruthy()
  })
})
