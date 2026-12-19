import React from "react"
import { fireEvent, render } from "@testing-library/react-native"

import { PaidBeforeList } from "@app/screens/send-bitcoin-screen/paid-before-list"
import { PaidRecipient } from "@app/screens/send-bitcoin-screen/known-recipients"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { ContextForScreen } from "../screens/helper"

loadLocale("en")

const recipients: PaidRecipient[] = [
  { key: "flash:flash", destination: "flash", kind: "flash" },
  {
    key: "lnaddr:bob@example.com",
    destination: "bob@example.com",
    kind: "lightning-address",
  },
]

const renderList = (list: PaidRecipient[], onSelect = jest.fn()) =>
  render(
    <ContextForScreen>
      <PaidBeforeList recipients={list} onSelect={onSelect} />
    </ContextForScreen>,
  )

describe("PaidBeforeList", () => {
  it("shows nothing when nobody has been paid", () => {
    const screen = renderList([])
    expect(screen.queryByText("Paid before")).toBeNull()
  })

  it("lists each recipient under its title", () => {
    const screen = renderList(recipients)
    expect(screen.getByText("Paid before")).toBeTruthy()
    expect(screen.getByText("flash")).toBeTruthy()
    expect(screen.getByText("bob@example.com")).toBeTruthy()
  })

  it("hands back the recipient that was tapped", () => {
    const onSelect = jest.fn()
    const screen = renderList(recipients, onSelect)

    fireEvent.press(screen.getByText("bob@example.com"))

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith(recipients[1])
  })
})
