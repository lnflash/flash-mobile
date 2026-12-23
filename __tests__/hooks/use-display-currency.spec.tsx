import { act, renderHook, waitFor } from "@testing-library/react-native"

import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { MockedProvider } from "@apollo/client/testing"
import { PropsWithChildren } from "react"
import * as React from "react"
import { IsAuthedContextProvider } from "@app/graphql/is-authed-context"
import {
  CurrencyListDocument,
  RealtimePriceDocument,
  WalletCurrency,
} from "@app/graphql/generated"

const mocksNgn = [
  {
    request: {
      query: RealtimePriceDocument,
    },
    result: {
      data: {
        me: {
          __typename: "User",
          id: "70df9822-efe0-419c-b864-c9efa99872ea",
          defaultAccount: {
            __typename: "Account",
            id: "84b26b88-89b0-5c6f-9d3d-fbead08f79d8",
            realtimePrice: {
              btcSatPrice: {
                base: 24015009766,
                offset: 12,
                currencyUnit: "USDCENT",
                __typename: "PriceOfOneSat",
              },
              denominatorCurrency: "NGN",
              id: "67b6e1d2-04c8-509a-abbd-b1cab08575d5",
              timestamp: 1677184189,
              usdCentPrice: {
                base: 100000000,
                offset: 6,
                currencyUnit: "USDCENT",
                __typename: "PriceOfOneUsdCent",
              },
              __typename: "RealtimePrice",
            },
          },
        },
      },
    },
  },
  {
    request: {
      query: CurrencyListDocument,
    },
    result: {
      data: {
        currencyList: [
          {
            flag: "🇳🇬",
            id: "NGN",
            name: "Nigerian Naira",
            symbol: "₦",
            fractionDigits: 2,
            __typename: "Currency",
          },
        ],
      },
    },
  },
]

const mocksJpy = [
  {
    request: {
      query: RealtimePriceDocument,
    },
    result: {
      data: {
        me: {
          __typename: "User",
          id: "70df9822-efe0-419c-b864-c9efa99872ea",
          defaultAccount: {
            __typename: "Account",
            id: "84b26b88-89b0-5c6f-9d3d-fbead08f79d8",
            realtimePrice: {
              btcSatPrice: {
                base: 24015009766,
                offset: 12,
                __typename: "PriceOfOneSat",
              },
              denominatorCurrency: "JPY",
              id: "67b6e1d2-04c8-509a-abbd-b1cab08575d5",
              timestamp: 1677184189,
              usdCentPrice: {
                base: 100000000,
                offset: 6,
                __typename: "PriceOfOneUsdCent",
              },
              __typename: "RealtimePrice",
            },
          },
        },
      },
    },
  },
  {
    request: {
      query: CurrencyListDocument,
    },
    result: {
      data: {
        currencyList: [
          {
            flag: "",
            id: "JPY",
            name: "Japanese Yen",
            symbol: "¥",
            fractionDigits: 0,
            __typename: "Currency",
          },
        ],
      },
    },
  },
]

/* eslint-disable react/display-name */
/* eslint @typescript-eslint/ban-ts-comment: "off" */
const wrapWithMocks =
  // @ts-ignore-next-line no-implicit-any error


    (mocks) =>
    ({ children }: PropsWithChildren) =>
      (
        <IsAuthedContextProvider value={true}>
          <MockedProvider mocks={mocks}>{children}</MockedProvider>
        </IsAuthedContextProvider>
      )

describe("usePriceConversion", () => {
  describe("testing moneyAmountToMajorUnitOrSats", () => {
    it("formats USDT cents as major units", async () => {
      const { result } = renderHook(useDisplayCurrency, {
        wrapper: wrapWithMocks([]),
      })

      const moneyAmount = {
        amount: 18,
        currency: WalletCurrency.Usdt,
        currencyCode: "USD",
      }

      expect(result.current.moneyAmountToMajorUnitOrSats(moneyAmount)).toBe(0.18)
      // USDT displays as USD (stablecoin → fiat display mapping)
      expect(result.current.formatMoneyAmount({ moneyAmount })).toBe("$0.18 USD")
    })

    it("with 0 digits", async () => {
      const { result } = renderHook(useDisplayCurrency, {
        wrapper: wrapWithMocks(mocksJpy),
      })

      await waitFor(() => {
        expect(result.current.displayCurrency).toBe("JPY")
        expect(result.current.fractionDigits).toBe(0)
      })

      const res = result.current.moneyAmountToMajorUnitOrSats({
        amount: 100,
        currency: "DisplayCurrency",
        currencyCode: "JPY",
      })

      expect(res).toBe(100)
    })

    it("with 2 digits", async () => {
      const { result } = renderHook(useDisplayCurrency, {
        wrapper: wrapWithMocks(mocksNgn),
      })

      await waitFor(() => expect(result.current.displayCurrency).toBe("NGN"))

      const res = result.current.moneyAmountToMajorUnitOrSats({
        amount: 10,
        currency: "DisplayCurrency",
        currencyCode: "NGN",
      })

      expect(res).toBe(0.1)
    })
  })

  it("unAuthed should return default value", async () => {
    const { result } = renderHook(useDisplayCurrency, {
      wrapper: wrapWithMocks([]),
    })

    expect(result.current).toMatchObject({
      fractionDigits: 2,
      fiatSymbol: "$",
      displayCurrency: "USD",
    })
  })

  it("authed but empty query should return default value", async () => {
    const { result } = renderHook(useDisplayCurrency, {
      wrapper: wrapWithMocks([]),
    })

    expect(result.current).toMatchObject({
      fractionDigits: 2,
      fiatSymbol: "$",
      displayCurrency: "USD",
    })

    // Let the (unmocked, so failing) price query settle.
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
    })

    expect(result.current).toMatchObject({
      fractionDigits: 2,
      fiatSymbol: "$",
      displayCurrency: "USD",
    })
  })

  it("authed should return NGN from mock", async () => {
    const { result } = renderHook(useDisplayCurrency, {
      wrapper: wrapWithMocks(mocksNgn),
    })

    expect(result.current).toMatchObject({
      fractionDigits: 2,
      fiatSymbol: "$",
      displayCurrency: "USD",
    })

    await waitFor(() => expect(result.current.displayCurrency).toBe("NGN"), {
      timeout: 4000,
    })

    expect(result.current).toMatchObject({
      fractionDigits: 2,
      fiatSymbol: "₦",
      displayCurrency: "NGN",
    })
  })

  it("converts USDT cents to display currency using USD-cent price", async () => {
    const { result } = renderHook(useDisplayCurrency, {
      wrapper: wrapWithMocks(mocksNgn),
    })

    await waitFor(() => expect(result.current.displayCurrency).toBe("NGN"), {
      timeout: 4000,
    })

    const displayAmount = result.current.moneyAmountToDisplayCurrencyString({
      moneyAmount: {
        amount: 100,
        currency: WalletCurrency.Usdt,
        currencyCode: "USDT",
      },
    })

    expect(displayAmount).toBe("₦100.00")
  })
})
