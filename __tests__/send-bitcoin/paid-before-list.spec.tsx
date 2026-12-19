import React from "react"
import { fireEvent, render } from "@testing-library/react-native"

import { PaidBeforeList } from "@app/screens/send-bitcoin-screen/paid-before-list"
import { PaidRecipient } from "@app/screens/send-bitcoin-screen/known-recipients"
import { recipientInitial } from "@app/components/style-guide/recipient-row"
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

  it("lists each recipient under its title, with how many there are", () => {
    const screen = renderList(recipients)
    expect(screen.getByText("Paid before")).toBeTruthy()
    expect(screen.getByText("2")).toBeTruthy()
    expect(screen.getByText("flash")).toBeTruthy()
    expect(screen.getByText("bob@example.com")).toBeTruthy()
  })

  it("says how each recipient is reached, in words and by its mark", () => {
    const screen = renderList(recipients)
    expect(screen.getByText("Flash")).toBeTruthy()
    expect(screen.getByText("Lightning")).toBeTruthy()
    expect(
      screen.getByTestId("recipient-route-flash", { includeHiddenElements: true }),
    ).toBeTruthy()
    expect(
      screen.getByTestId("recipient-route-lightning", { includeHiddenElements: true }),
    ).toBeTruthy()
  })

  it("names each row for screen readers", () => {
    const screen = renderList(recipients)
    expect(screen.getByLabelText("flash, Flash")).toBeTruthy()
    expect(screen.getByLabelText("bob@example.com, Lightning")).toBeTruthy()
  })

  it("hands back the recipient that was tapped", () => {
    const onSelect = jest.fn()
    const screen = renderList(recipients, onSelect)

    fireEvent.press(screen.getByText("bob@example.com"))

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith(recipients[1])
  })
})

describe("recipientInitial", () => {
  it("takes the first letter, in capitals", () => {
    expect(recipientInitial("flash")).toBe("F")
    expect(recipientInitial("  bob@example.com")).toBe("B")
  })

  it("skips leading symbols and accepts digits and other alphabets", () => {
    expect(recipientInitial("_marcia")).toBe("M")
    expect(recipientInitial("7eleven")).toBe("7")
    expect(recipientInitial("émile")).toBe("É")
  })

  it("falls back to a question mark", () => {
    expect(recipientInitial("")).toBe("?")
    expect(recipientInitial("__")).toBe("?")
  })
})
