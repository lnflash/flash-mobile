import React, { useEffect, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"

import { Screen } from "@app/components/screen"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import type {
  VisaCardHistoryPurchase,
  VisaCardView as VisaCardViewModel,
} from "./view-model"
import { VisaCardHistoryView } from "./visa-card-history"
import { VisaCardErrorView, VisaCardView } from "./visa-card-view"

const terms: VisaCardViewModel["termsLinks"] = [
  { kind: "USER_TERMS", url: "https://example.invalid/terms" },
  { kind: "E_SIGN", url: "https://example.invalid/e-sign" },
  { kind: "PRIVACY", url: "https://example.invalid/privacy" },
]

const base: VisaCardViewModel = {
  screen: "card",
  frozen: false,
  ready: false,
  last4: "4242",
  expiry: "12/29",
  balance: "$45.50",
  pendingCents: 0,
  recent: [
    {
      id: "g1",
      merchant: "Blue Mountain Coffee",
      amount: "-$4.50",
      credit: false,
      status: "pending",
    },
    {
      id: "g2",
      merchant: "Island Grocers",
      amount: "-$12.80",
      credit: false,
      status: "declined",
    },
    { id: "g3", merchant: "Rum Bar", amount: "$5.00", credit: true, status: "done" },
  ],
  waiting: false,
  testTools: true,
  termsVersion: "gallery",
  termsLinks: terms,
  loads: [],
}

const STATES = {
  start: { ...base, screen: "start", last4: undefined, expiry: undefined },
  ready: { ...base, screen: "start", ready: true, last4: undefined, expiry: undefined },
  identity: { ...base, screen: "identity", last4: undefined, expiry: undefined },
  checking: { ...base, screen: "checking", last4: undefined, expiry: undefined },
  rejected: { ...base, screen: "rejected", last4: undefined, expiry: undefined },
  making: { ...base, screen: "making", last4: undefined, expiry: undefined },
  card: base,
  revealed: base,
  frozen: { ...base, frozen: true },
  empty: { ...base, recent: [], balance: "$0.00" },
  off: { ...base, screen: "off", last4: undefined, expiry: undefined },
} satisfies Record<string, VisaCardViewModel>

const DAY = 24 * 60 * 60

/**
 * Twelve purchases across today, yesterday and three days ago, newest first:
 * one pending, one declined, one refund, the rest settled. Times are seconds.
 */
const historyFixtures = (now: number): VisaCardHistoryPurchase[] => {
  const rows: Array<[string, string, boolean, "pending" | "done" | "declined", number]> =
    [
      ["Blue Mountain Coffee", "-$4.50", false, "pending", 600],
      ["Island Grocers", "-$32.15", false, "done", 3600],
      ["Kingston Books", "-$18.00", false, "declined", 2 * 3600],
      ["Rum Bar", "$5.00", true, "done", 3 * 3600],
      ["Harbour Taxi", "-$9.40", false, "done", DAY + 600],
      ["Sunrise Bakery", "-$3.25", false, "done", DAY + 3600],
      ["Port Pharmacy", "-$11.60", false, "done", DAY + 2 * 3600],
      ["Coral Cinema", "-$14.00", false, "done", DAY + 4 * 3600],
      ["Beach Shack", "-$7.80", false, "done", 3 * DAY + 600],
      ["Market Stall", "-$2.50", false, "done", 3 * DAY + 3600],
      ["Ferry Tickets", "-$21.00", false, "done", 3 * DAY + 2 * 3600],
      ["Hilltop Cafe", "-$6.20", false, "done", 3 * DAY + 5 * 3600],
    ]
  return rows.map(([merchant, amount, credit, status, ago], index) => ({
    id: `h${index + 1}`,
    merchant,
    amount,
    credit,
    status,
    createdAt: now - ago,
  }))
}

type Key = keyof typeof STATES | "made" | "error" | "history"
const KEYS: Key[] = [
  "start",
  "ready",
  "identity",
  "checking",
  "rejected",
  "making",
  "made",
  "card",
  "revealed",
  "frozen",
  "empty",
  "error",
  "history",
  "off",
]

const noop = () => undefined

/** The gallery is a design tool for test servers: never on Main. */
export const visaCardGalleryAllowed = (instanceId: string): boolean =>
  instanceId !== "Main"

/**
 * Every state of the Visa card screen, drawn by the real view from fixed
 * fixtures, for design review on test servers. It makes no server calls:
 * freeze, add money and the test purchase change only this screen's copy.
 */
export const VisaCardGalleryScreen: React.FC = () => {
  const sg = useStyleGuide()
  const [key, setKey] = useState<Key>("card")
  const [view, setView] = useState<VisaCardViewModel>(base)
  // Placeholder dots only: the gallery never loads a card page or shows digits.
  const [preview, setPreview] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const counter = useRef(0)

  const { appConfig } = useAppConfig()

  useEffect(() => () => clearTimeout(timer.current), [])

  // The developer screen hides the button on Main; this stops a stray navigate.
  if (!visaCardGalleryAllowed(appConfig.galoyInstance.id)) return null

  const pick = (next: Key) => {
    clearTimeout(timer.current)
    setKey(next)
    setPreview(next === "revealed")
    if (next === "error" || next === "history") return
    if (next === "made") {
      setView(STATES.making)
      timer.current = setTimeout(() => setView(base), 1800)
      return
    }
    setView(STATES[next])
  }

  const cents = (text?: string) =>
    Math.round(Number((text ?? "$0").replace("$", "")) * 100)
  const dollars = (value: number) =>
    `$${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`

  return (
    <Screen
      preset="fixed"
      style={{ paddingHorizontal: sg.space.page, paddingVertical: sg.space.lg }}
    >
      <View style={[styles.chips, { gap: sg.space.xs, marginBottom: sg.space.lg }]}>
        {KEYS.map((item) => (
          <Pressable
            key={item}
            onPress={() => pick(item)}
            testID={`visa-gallery-${item}`}
            accessibilityRole="button"
            accessibilityLabel={item}
            style={[
              styles.chip,
              {
                backgroundColor: item === key ? sg.color.text : sg.row.avatarFill,
                borderColor: sg.row.avatarBorder,
              },
            ]}
          >
            <Text
              style={{
                color: item === key ? sg.color.page : sg.color.text,
                fontFamily: sg.font.medium,
                fontSize: sg.type.caption.size,
              }}
            >
              {item}
            </Text>
          </Pressable>
        ))}
      </View>
      {key === "error" ? <VisaCardErrorView onRetry={noop} /> : null}
      {key === "history" ? (
        <View style={[styles.history, { marginHorizontal: -sg.space.page }]}>
          <VisaCardHistoryView
            purchases={historyFixtures(Math.floor(Date.now() / 1000))}
            last4={base.last4}
            status="ready"
            hasMore={false}
            loadingMore={false}
            moreFailed={false}
            refreshing={false}
            onEndReached={noop}
            onRefresh={noop}
            onRetry={noop}
          />
        </View>
      ) : null}
      {key === "error" || key === "history" ? null : (
        <VisaCardView
          key={key}
          view={view}
          busy={false}
          onStart={noop}
          onOpenTerms={noop}
          onVerify={noop}
          onIssue={noop}
          onReveal={() => setPreview(true)}
          revealPreview={preview}
          onHideNumber={() => setPreview(false)}
          onFreeze={(frozen) => setView((current) => ({ ...current, frozen }))}
          onAddTestMoney={() =>
            setView((current) => ({
              ...current,
              balance: dollars(cents(current.balance) + 5000),
            }))
          }
          onTestPurchase={() => {
            counter.current += 1
            setView((current) => ({
              ...current,
              balance: dollars(Math.max(0, cents(current.balance) - 450)),
              recent: [
                {
                  id: `t${counter.current}`,
                  merchant: "Blue Mountain Coffee",
                  amount: "-$4.50",
                  credit: false,
                  status: "done" as const,
                },
                ...current.recent,
              ].slice(0, 3),
            }))
          }}
          onSupport={noop}
        />
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  history: {
    flex: 1,
  },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  chip: {
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
})
