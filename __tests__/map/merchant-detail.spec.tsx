import { it } from "@jest/globals"

import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render, fireEvent } from "@testing-library/react-native"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"
import { BusinessCardModal } from "@app/components/map-screen/BusinessCardModal"
import type { Source } from "@app/components/map-screen/map-places"

jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ LL: i18nObject("en") }),
}))
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, left: 0, bottom: 0, right: 0 }),
}))

loadLocale("en")
function openPlace(source: Source) {
  const directions = jest.fn()
  const pay = jest.fn()
  const chat = jest.fn()
  const result = render(
    <ThemeProvider theme={createTheme({ mode: "dark" })}>
      <BusinessCardModal
        item={{
          key: source,
          name: "Corner Shop",
          source,
          username: "merchant",
          coordinate: { latitude: 18, longitude: -77 },
        }}
        chatEnabled
        currentUsername="customer"
        onClose={jest.fn()}
        onPayBusiness={pay}
        onGetDirections={directions}
        onChat={chat}
      />
    </ThemeProvider>,
  )
  return { ...result, directions, pay, chat }
}
it("offers directions and credits the map source for a community place", () => {
  const view = openPlace("btcmap")
  expect(view.queryByTestId("merchant-pay")).toBeNull()
  expect(view.queryByTestId("merchant-chat")).toBeNull()
  expect(view.getByText("© OpenStreetMap contributors")).toBeTruthy()
  fireEvent.press(view.getByTestId("merchant-directions"))
  expect(view.directions).toHaveBeenCalledTimes(1)
})
const destinations: Array<["flash" | "blink", string]> = [
  ["flash", "flashapp.me"],
  ["blink", "blink.sv"],
]
it.each(destinations)(
  "keeps %s merchant actions tied to its account",
  (source, domain) => {
    const view = openPlace(source)
    expect(view.getByText("merchant@" + domain)).toBeTruthy()
    fireEvent.press(view.getByTestId("merchant-pay"))
    expect(view.pay).toHaveBeenCalledTimes(1)
    if (source === "flash") {
      fireEvent.press(view.getByTestId("merchant-chat"))
      expect(view.chat).toHaveBeenCalledTimes(1)
    } else expect(view.queryByTestId("merchant-chat")).toBeNull()
  },
)
