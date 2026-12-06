import React from "react"
import { Animated, AccessibilityInfo } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { act, fireEvent, render, screen } from "@testing-library/react-native"

import { PriceHistory } from "@app/components/price-history"
import {
  bitcoinUsdSeries,
  satsForTenDollars,
} from "@app/components/price-history/price-series"
import { i18nObject } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/i18n-util.sync"

loadLocale("en")
jest.mock("@app/i18n/i18n-react", () => ({
  useI18nContext: () => ({ locale: "en", LL: i18nObject("en") }),
}))
const mockQuery = jest.fn()
jest.mock("@app/graphql/generated", () => ({
  ...jest.requireActual("@app/graphql/generated"),
  useBtcPriceListQuery: (options: unknown) => mockQuery(options),
}))

const point = (
  timestamp: number,
  base: number,
  { offset = 4, currencyUnit = "USDCENT" } = {},
) => ({
  __typename: "PricePoint" as const,
  timestamp,
  price: { __typename: "Price" as const, base, offset, currencyUnit },
})
const response = [
  point(1_700_000_000, 50_000_000_000),
  point(1_700_003_600, 60_000_000_000),
]
const show = () =>
  render(
    <ThemeProvider theme={createTheme()}>
      <PriceHistory />
    </ThemeProvider>,
  )

it("uses each BTC observation's own scale, removes invalid points and keeps the latest duplicate", () => {
  expect(
    bitcoinUsdSeries([
      response[1],
      null,
      point(100, 0),
      point(200, 10, { offset: 0, currencyUnit: "JPY" }),
      point(0, 100),
      response[0],
      point(response[1].timestamp, 6_050_000, { offset: 0 }),
    ]),
  ).toEqual([
    { time: response[0].timestamp, usd: 50_000 },
    { time: response[1].timestamp, usd: 60_500 },
  ])
  expect(satsForTenDollars(50_000)).toBe(20_000)
  expect(satsForTenDollars(100_000)).toBe(10_000)
})

it("shows the actual selected quote and changes ranges without carrying it across", async () => {
  mockQuery.mockImplementation(({ variables }) => ({
    data: { btcPriceList: variables.range === "ONE_WEEK" ? [response[0]] : response },
  }))
  show()
  expect(screen.getByText("$60,000.00")).toBeTruthy()
  expect(screen.getByText("Up 20.00%")).toBeTruthy()
  expect(screen.getByText("≈ 16,667 sats")).toBeTruthy()
  const trace = screen.getByRole("adjustable")
  fireEvent(trace, "accessibilityAction", { nativeEvent: { actionName: "decrement" } })
  expect(screen.getByText("$50,000.00")).toBeTruthy()
  expect(screen.getByText("≈ 20,000 sats")).toBeTruthy()
  fireEvent.press(screen.getByTestId("price-range-ONE_WEEK"))
  await act(async () => {})
  expect(screen.getByText("Unchanged")).toBeTruthy()
  fireEvent.press(screen.getByTestId("price-range-ONE_DAY"))
  expect(screen.getByText("$60,000.00")).toBeTruthy()
})

it("allows retry and range changes with an empty response", () => {
  const refetch = jest.fn().mockResolvedValue({})
  mockQuery.mockReturnValue({ data: { btcPriceList: [] }, refetch })
  show()
  expect(screen.getByText("Price history unavailable")).toBeTruthy()
  fireEvent.press(screen.getByRole("button", { name: "Try Again" }))
  expect(refetch).toHaveBeenCalledTimes(1)
  fireEvent.press(screen.getByTestId("price-range-FIVE_YEARS"))
  expect(mockQuery).toHaveBeenLastCalledWith(
    expect.objectContaining({ variables: { range: "FIVE_YEARS" } }),
  )
})

it("scrubs by elapsed time across uneven intervals and returns to the latest tick on lift", async () => {
  mockQuery.mockReturnValue({
    data: {
      btcPriceList: [
        point(100, 50_000_000_000),
        point(102, 55_000_000_000),
        point(200, 60_000_000_000),
      ],
    },
  })
  show()
  await act(async () => {})
  const trace = screen.getByTestId("bitcoin-price-trace")
  fireEvent(trace, "layout", { nativeEvent: { layout: { width: 242 } } })
  fireEvent(trace, "responderGrant", { nativeEvent: { locationX: 67 } })
  expect(screen.getByText("$55,000.00")).toBeTruthy()
  fireEvent(trace, "responderMove", { nativeEvent: { locationX: 200 } })
  expect(screen.getByText("$60,000.00")).toBeTruthy()
  fireEvent(trace, "responderMove", { nativeEvent: { locationX: 21 } })
  expect(screen.getByText("$50,000.00")).toBeTruthy()
  fireEvent(trace, "responderRelease", {})
  expect(screen.getByText("$60,000.00")).toBeTruthy()
})

it("draws the final trace without starting its animation when Reduce Motion is on", async () => {
  const preference = jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(true)
  const timing = jest.spyOn(Animated, "timing")
  try {
    mockQuery.mockReturnValue({ data: { btcPriceList: response } })
    show()
    await act(async () => {})
    fireEvent(screen.getByTestId("bitcoin-price-trace"), "layout", {
      nativeEvent: { layout: { width: 340 } },
    })
    expect(screen.getByText("$60,000.00")).toBeTruthy()
    expect(timing).not.toHaveBeenCalled()
  } finally {
    preference.mockRestore()
    timing.mockRestore()
  }
})
