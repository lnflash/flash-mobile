// The style guide's amount, activity list and floating tab bar.
import React from "react"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { fireEvent, render, screen } from "@testing-library/react-native"
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs"

import {
  ActivityCard,
  ActivityRow,
  BigAmount,
  FloatingTabBar,
  HIDDEN_AMOUNT,
  splitAmount,
  TabSymbol,
} from "../../app/components/style-guide"

const inMode = (mode: "light" | "dark", node: React.ReactElement) =>
  render(<ThemeProvider theme={createTheme({ mode })}>{node}</ThemeProvider>)

describe("splitAmount", () => {
  it("splits two-digit minor units, with what follows them, from the whole", () => {
    expect(splitAmount("J$24,850.00")).toEqual({ whole: "J$24,850", fraction: ".00" })
    expect(splitAmount("24.850,00 €")).toEqual({ whole: "24.850", fraction: ",00 €" })
    expect(splitAmount("$0.07")).toEqual({ whole: "$0", fraction: ".07" })
  })

  it("leaves an amount without minor units whole", () => {
    expect(splitAmount("2,100 sats")).toEqual({ whole: "2,100 sats", fraction: "" })
    expect(splitAmount("J$1,000")).toEqual({ whole: "J$1,000", fraction: "" })
    expect(splitAmount("")).toEqual({ whole: "", fraction: "" })
  })
})

describe("BigAmount", () => {
  it("draws the minor units apart, in equal-width digits, on one line that fits", () => {
    inMode("light", <BigAmount text="J$24,850.00" testID="amount" />)
    const amount = screen.getByTestId("amount")
    expect(amount.props.numberOfLines).toBe(1)
    expect(amount.props.adjustsFontSizeToFit).toBe(true)
    expect(screen.getByText(".00")).toBeTruthy()
    expect(JSON.stringify(amount.props.style)).toContain("tabular-nums")
  })

  it("shows the hidden mark and no digits while balances are hidden", () => {
    inMode("dark", <BigAmount text="J$24,850.00" hidden testID="amount" />)
    expect(screen.getByText(HIDDEN_AMOUNT)).toBeTruthy()
    expect(screen.queryByText(/24,850/)).toBeNull()
  })
})

describe("ActivityRow and ActivityCard", () => {
  it("sign money in with + and money out with a minus, each with its badge", () => {
    const onSeeAll = jest.fn()
    const onRow = jest.fn()
    inMode(
      "light",
      <ActivityCard
        title="Recent activity"
        seeAllLabel="See all activity"
        onSeeAll={onSeeAll}
      >
        <ActivityRow
          route="flash"
          direction="in"
          title="tanya"
          subtitle="9:41"
          amount="J$2,000.00"
          onPress={onRow}
          testID="row-in"
        />
        <ActivityRow
          route="flash"
          direction="out"
          title="Marcia's Shop"
          subtitle="26/11"
          amount="J$650.00"
          onPress={onRow}
        />
      </ActivityCard>,
    )
    expect(screen.getByText("+J$2,000.00")).toBeTruthy()
    expect(screen.getByText("−J$650.00")).toBeTruthy()
    expect(
      screen.getByTestId("transaction-route-flash-in", { includeHiddenElements: true }),
    ).toBeTruthy()
    expect(
      screen.getByTestId("transaction-route-flash-out", { includeHiddenElements: true }),
    ).toBeTruthy()
    expect(screen.getByLabelText("Recent activity")).toBeTruthy()
    fireEvent.press(screen.getByRole("button", { name: "See all activity" }))
    expect(onSeeAll).toHaveBeenCalledTimes(1)
    fireEvent.press(screen.getByTestId("row-in"))
    expect(onRow).toHaveBeenCalledTimes(1)
  })

  it("hide the amount while balances are hidden", () => {
    inMode(
      "dark",
      <ActivityRow
        route="lightning"
        direction="in"
        title="Received"
        subtitle="9:41"
        amount="J$2,000.00"
        hidden
        onPress={jest.fn()}
      />,
    )
    expect(screen.getByText(HIDDEN_AMOUNT)).toBeTruthy()
    expect(screen.queryByText(/2,000/)).toBeNull()
  })
})

describe("FloatingTabBar", () => {
  const route = (name: string) => ({ key: `${name}-key`, name, params: undefined })
  const props = (
    index: number,
    hiddenOn?: string,
  ): BottomTabBarProps & { navigation: { emit: jest.Mock; navigate: jest.Mock } } => {
    const routes = [route("Home"), route("Map"), route("Scan")]
    const descriptors = Object.fromEntries(
      routes.map((r) => [
        r.key,
        {
          options: {
            title: r.name,
            tabBarAccessibilityLabel: r.name,
            tabBarTestID: r.name,
            tabBarStyle: r.name === hiddenOn ? { display: "none" } : undefined,
            tabBarIcon: ({ focused }: { focused: boolean }) => (
              <TabSymbol name={r.name === "Home" ? "home" : "map"} focused={focused} />
            ),
          },
        },
      ]),
    )
    return {
      state: { index, routes, key: "tabs", routeNames: routes.map((r) => r.name) },
      descriptors,
      navigation: {
        emit: jest.fn(() => ({ defaultPrevented: false })),
        navigate: jest.fn(),
      },
      insets: { top: 0, bottom: 34, left: 0, right: 0 },
    } as unknown as BottomTabBarProps & {
      navigation: { emit: jest.Mock; navigate: jest.Mock }
    }
  }

  it("names every tab, marks the current one, and navigates after tabPress", () => {
    const p = props(0)
    inMode("light", <FloatingTabBar {...p} />)
    expect(screen.getByRole("tab", { name: "Home" }).props.accessibilityState).toEqual({
      selected: true,
    })
    fireEvent.press(screen.getByRole("tab", { name: "Map" }))
    expect(p.navigation.emit).toHaveBeenCalledWith({
      type: "tabPress",
      target: "Map-key",
      canPreventDefault: true,
    })
    expect(p.navigation.navigate).toHaveBeenCalledWith({
      name: "Map",
      params: undefined,
      merge: true,
    })
  })

  it("shows symbols only", () => {
    inMode("dark", <FloatingTabBar {...props(1)} />)
    expect(screen.queryByText("Home")).toBeNull()
    expect(screen.getAllByTestId("tab-symbol-map")).toHaveLength(2)
  })

  it("hides itself on a route that hides the tab bar", () => {
    inMode("light", <FloatingTabBar {...props(2, "Scan")} />)
    expect(screen.queryByTestId("floating-tab-bar")).toBeNull()
  })
})
