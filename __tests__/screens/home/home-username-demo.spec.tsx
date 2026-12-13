// The reviewer's demo (app/review-demo) draws its own sample Home with no
// Lightning address. The username caption of the live Home (ENG-933) must not
// appear there: no "@", no "undefined", no empty tap target.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render, screen, within } from "@testing-library/react-native"

import { fresh } from "../../../app/review-demo/book"
import { DemoRepository } from "../../../app/review-demo/repository"
import { DemoWallet } from "../../../app/review-demo/wallet"

const mockKv = new Map<string, string>()
const storage = {
  getItem: async (k: string) => mockKv.get(k) ?? null,
  setItem: async (k: string, v: string) => {
    mockKv.set(k, v)
  },
  removeItem: async (k: string) => {
    mockKv.delete(k)
  },
}

it("shows the demo account's name in its own place and no username caption", () => {
  const book = fresh(1730000000000)
  render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <DemoWallet
        repo={new DemoRepository(storage)}
        book={book}
        onExit={async () => {}}
      />
    </ThemeProvider>,
  )
  expect(screen.queryByTestId("home-username")).toBeNull()
  // The live Home's header is not drawn in the demo at all.
  expect(screen.queryByTestId("home-profile")).toBeNull()
  expect(screen.queryByText(/undefined/)).toBeNull()
  // The demo's header holds only its logo and the demo tag: no handle.
  const tag = screen.getByText("DEMO · SIMULATED FUNDS")
  const header = tag.parent?.parent?.parent
  expect(header).toBeTruthy()
  if (header) expect(within(header).queryByText(/@/)).toBeNull()
  // The account's name is where the demo already shows it.
  expect(screen.getByText(new RegExp(`${book.name} · Level`))).toBeTruthy()
})
