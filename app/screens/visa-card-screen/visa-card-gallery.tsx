import React, { useEffect, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { LayoutAnimationConfig } from "react-native-reanimated"

import type { Key as AmountKey } from "@app/components/amount-input-screen/number-pad-reducer"
import { Screen } from "@app/components/screen"
import type { VisaCardLoadAttempt } from "@app/hooks/use-visa-card"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import type {
  VisaCardLoad,
  VisaCardView as VisaCardViewModel,
  VisaCardViewState,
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

const DAY = 24 * 60 * 60

const nowSec = (): number => Math.floor(Date.now() / 1000)

/** What one load may take, and what is left of the day and of Cash. */
const limits = {
  minCents: 100,
  maxCents: 500,
  leftTodayCents: 100000,
  cashCents: 25000,
}

const withLoad: VisaCardViewModel = { ...base, load: limits }

const loadFixture = (
  id: string,
  status: VisaCardLoad["status"],
  amountCents = 100,
): VisaCardLoad => ({ id, amountCents, status, createdAt: nowSec() })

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
  load: withLoad,
  loadTyped: withLoad,
  loadCap: withLoad,
  loadLimit: {
    ...withLoad,
    load: { ...limits, maxCents: 5000, leftTodayCents: 400 },
  },
  loadCash: { ...withLoad, load: { ...limits, cashCents: 50 } },
  loadFrozen: { ...withLoad, frozen: true },
  loadBusy: { ...withLoad, lastLoad: loadFixture("g-busy", "PENDING") },
  loadSending: withLoad,
  loadDone: {
    ...withLoad,
    balance: "$46.50",
    loads: [loadFixture("g-done", "DONE")],
  },
  loadReturned: withLoad,
  loadFailed: withLoad,
  loadChecking: withLoad,
  loadOff: base,
  off: { ...base, screen: "off", last4: undefined, expiry: undefined },
} satisfies Record<string, VisaCardViewModel>

/** "1.00" as the amount keys would have typed it. */
const typed = (text: string): AmountKey[] => text.split("") as AmountKey[]

type ScreenKey = keyof typeof STATES

type Key = ScreenKey | "made" | "error" | "history"

/** The load mode script each entry opens with. */
const PREVIEWS: Partial<Record<Key, { keys: AmountKey[]; sending?: boolean }>> = {
  load: { keys: [] },
  loadTyped: { keys: typed("1.00") },
  loadCap: { keys: typed("6.00") },
  loadLimit: { keys: typed("5.00") },
  loadCash: { keys: typed("1.00") },
  loadFrozen: { keys: typed("1.00") },
  loadBusy: { keys: [] },
  loadSending: { keys: typed("1.00"), sending: true },
  loadDone: { keys: typed("1.00") },
  loadReturned: { keys: typed("1.00") },
  loadFailed: { keys: typed("1.00") },
  loadChecking: { keys: typed("1.00") },
}

/** The load each entry's confirm answers with; the rest never answer or fail. */
const STARTS: Partial<Record<Key, VisaCardLoad>> = {
  loadDone: loadFixture("g-done", "DONE"),
  loadReturned: loadFixture("g-returned", "RETURNED"),
  loadFailed: loadFixture("g-failed", "FAILED"),
  loadChecking: loadFixture("g-checking", "CHECKING"),
}

/**
 * Twelve purchases across today, yesterday and three days ago, newest first:
 * one pending, one declined, one refund, the rest settled. Times are seconds.
 */
const historyFixtures = (now: number): VisaCardViewState["purchases"] => {
  const rows: Array<
    [string, number, boolean, "PENDING" | "SETTLED" | "DECLINED", number]
  > = [
    ["Blue Mountain Coffee", 450, false, "PENDING", 600],
    ["Island Grocers", 3215, false, "SETTLED", 3600],
    ["Kingston Books", 1800, false, "DECLINED", 2 * 3600],
    ["Rum Bar", 500, true, "SETTLED", 3 * 3600],
    ["Harbour Taxi", 940, false, "SETTLED", DAY + 600],
    ["Sunrise Bakery", 325, false, "SETTLED", DAY + 3600],
    ["Port Pharmacy", 1160, false, "SETTLED", DAY + 2 * 3600],
    ["Coral Cinema", 1400, false, "SETTLED", DAY + 4 * 3600],
    ["Beach Shack", 780, false, "SETTLED", 3 * DAY + 600],
    ["Market Stall", 250, false, "SETTLED", 3 * DAY + 3600],
    ["Ferry Tickets", 2100, false, "SETTLED", 3 * DAY + 2 * 3600],
    ["Hilltop Cafe", 620, false, "SETTLED", 3 * DAY + 5 * 3600],
  ]
  return rows.map(([merchant, amountCents, isCredit, status, ago], index) => ({
    id: `h${index + 1}`,
    merchant,
    amountCents,
    isCredit,
    status,
    createdAt: now - ago,
  }))
}

/** Three loads, one per settled state, timed in among the purchases. */
const historyLoads = (now: number): ReadonlyArray<VisaCardLoad> => [
  { id: "hl1", amountCents: 2000, status: "DONE", createdAt: now - 1200 },
  { id: "hl2", amountCents: 1000, status: "PENDING", createdAt: now - (3 * 3600 + 900) },
  { id: "hl3", amountCents: 1500, status: "RETURNED", createdAt: now - (DAY + 1800) },
]

/** Every entry the gallery offers, in the order its chips are drawn. */
export const visaCardGalleryKeys: Key[] = [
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
  "load",
  "loadTyped",
  "loadCap",
  "loadLimit",
  "loadCash",
  "loadFrozen",
  "loadBusy",
  "loadSending",
  "loadDone",
  "loadReturned",
  "loadFailed",
  "loadChecking",
  "loadOff",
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
        {visaCardGalleryKeys.map((item) => (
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
            purchases={historyFixtures(nowSec())}
            loads={historyLoads(nowSec())}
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
        // A chip swaps the whole view: its exit fades are skipped, so no faded
        // view is still held while the next one mounts in its place.
        <LayoutAnimationConfig key={key} skipExiting>
          <VisaCardView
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
            loadPreview={PREVIEWS[key]}
            onLoad={(amountCents) => {
              if (key === "loadSending") {
                // Never settles: the entry holds on its sending face.
                return new Promise<VisaCardLoadAttempt>(() => {
                  /* the server never answers in the gallery */
                })
              }
              const started = STARTS[key]
              if (started) {
                return Promise.resolve({
                  kind: "started" as const,
                  load: { ...started, amountCents },
                })
              }
              return Promise.resolve({ kind: "network" as const })
            }}
          />
        </LayoutAnimationConfig>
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
