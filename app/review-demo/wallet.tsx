import { layout } from "./layout"
import React, { useCallback, useEffect, useRef, useState } from "react"
import {
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native"
import { FlashLogo } from "@app/components/style-guide/flash-logo"
import { HeroSurface } from "@app/components/style-guide/hero-surface"
import { BigAmount } from "@app/components/style-guide/amount-text"
import { CashCoin, BitcoinCoin } from "@app/components/style-guide/coins"
import { TabArtwork, TabArtworkName } from "@app/components/style-guide/tab-artwork"
import { Book, balances, display, Wallet } from "./book"
import { DemoRepository } from "./repository"
import { Action, Chip, Field, Item, Txt, useColors } from "./controls"
import { listed, PaymentPage, section } from "./payments"
import { showDemoFlight } from "./live"
import { Explore } from "./explore"
import { Page, PageName } from "./pages"
const home: Page = { name: "Home" }
const tabs: [TabArtworkName, PageName][] = [
  ["home", "Home"],
  ["chat", "Chat"],
  ["map", "Map"],
  ["scan", "Scan"],
]
const paymentPages = new Set<PageName>([
  "Send",
  "Receive",
  "Amount",
  "Approve",
  "Receipt",
  "Top up",
  "Cash out",
  "Exchange",
])
export function DemoWallet({
  repo,
  book,
  onExit,
}: {
  repo: DemoRepository
  book: Book
  onExit: () => Promise<void>
}) {
  const [stack, U] = useState<Page[]>([home]),
    [w, W] = useState<Wallet>(book.defaultWallet ?? "cash"),
    [filter, F] = useState("All"),
    [q, Q] = useState(""),
    [failure, E] = useState("")
  const sc = useRef<ScrollView>(null)
  const c = useColors()
  const p = stack[stack.length - 1]
  const balance = balances(book)
  const rootWallet = book.advanced ? w : "cash"
  const lastFlight = useRef(new Map<string, string>())
  useEffect(() => {
    book.rows
      .filter((x) => x.following)
      .forEach((r) => {
        const key = r.time + "/" + r.id
        const marker = r.phase + "/" + book.hidden
        if (lastFlight.current.get(key) === marker) return
        lastFlight.current.set(key, marker)
        showDemoFlight(r, book.hidden).catch(() => {
          lastFlight.current.delete(key)
        })
      })
  }, [book.rows, book.hidden])
  const finishFlights = async () => {
    await Promise.all(
      book.rows
        .filter((r) => r.following && r.phase !== "Paid" && r.phase !== "Canceled")
        .map((r) => showDemoFlight(r, book.hidden, true).catch(() => undefined)),
    )
    lastFlight.current.clear()
  }
  const go = (next: Page) => {
    E("")
    U((s) => (next.name === "Home" ? [home] : [...s, next]))
  }
  const replace = (next: Page) =>
    U((s) => (next.name === "Receipt" ? [home, next] : [...s.slice(0, -1), next]))
  const back = useCallback(() => {
    if (stack.length <= 1) return false
    U((s) => s.slice(0, -1))
    return true
  }, [stack.length])
  useEffect(() => {
    const l = BackHandler.addEventListener("hardwareBackPress", back)
    return () => l.remove()
  }, [back])
  useEffect(() => {
    sc.current?.scrollTo({ y: 0, animated: false })
  }, [p])
  const change = (fn: (b: Book) => Book) =>
    repo.change(fn).catch(() => E("Could not save the demo. Please try again."))
  const jump = (name: PageName, label?: string, detail?: string) => (
    <Item
      key={name}
      id={"review-open-" + name.replace(/ /g, "-").toLowerCase()}
      label={label ?? name}
      detail={detail}
      onPress={() => go({ name })}
    />
  )
  const exit = () =>
    Alert.alert("Exit demo?", "Only sample data will be cleared.", [
      { text: "Stay", style: "cancel" },
      {
        text: "Exit demo",
        onPress: () => {
          finishFlights()
            .then(onExit)
            .catch(() => E("Could not close the demo."))
        },
      },
    ])
  const reset = () =>
    Alert.alert("Reset demo?", "Restore the original sample balances and activity.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Reset demo",
        onPress: () => {
          finishFlights()
            .then(() => repo.start())
            .then(() => {
              W("cash")
              Q("")
              F("All")
              go(home)
            })
            .catch(() => E("Could not reset the demo."))
        },
      },
    ])
  const adv = (
    <Item
      label={book.advanced ? "Hide Bitcoin" : "Show Bitcoin"}
      detail={book.advanced ? "Bitcoin wallet visible" : "Open the sample Bitcoin wallet"}
      onPress={() => {
        change((b) => ({ ...b, advanced: !b.advanced }))
        W("cash")
      }}
    />
  )
  let content: React.ReactNode
  if (p.name === "Home")
    content = (
      <>
        <HeroSurface height={214} contentStyle={layout.hero}>
          {book.advanced ? (
            <View style={layout.coins}>
              {(["cash", "bitcoin"] as const).map((k, i) => (
                <Pressable
                  key={k}
                  accessibilityRole="button"
                  accessibilityLabel={i ? "Bitcoin wallet" : "Cash wallet"}
                  accessibilityState={{ selected: rootWallet === k }}
                  onPress={() => W(k)}
                  style={[layout.coinButton, rootWallet === k ? undefined : layout.dim]}
                >
                  {i ? <BitcoinCoin size={34} /> : <CashCoin size={34} />}
                </Pressable>
              ))}
            </View>
          ) : (
            <Txt kind="sub">Cash balance</Txt>
          )}
          <BigAmount
            text={display(balance[rootWallet], rootWallet, book.currency)}
            hidden={book.hidden}
            testID="review-home-balance"
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => go({ name: "Flashcard" })}
            style={layout.cardBalance}
          >
            <Txt kind="strong">
              {book.hidden
                ? "Flashcard · ••••"
                : "Flashcard · " + display(balance.card, "card")}
            </Txt>
          </Pressable>
        </HeroSurface>
        <View style={layout.actions}>
          <View style={layout.fill}>
            <Action
              label="Send"
              id="review-send"
              onPress={() => go({ name: "Send", wallet: rootWallet })}
            />
          </View>
          <View style={layout.fill}>
            <Action
              secondary
              label="Receive"
              id="review-receive"
              onPress={() => go({ name: "Receive", wallet: rootWallet })}
            />
          </View>
          <Chip label="•••" id="review-more" onPress={() => go({ name: "More" })} />
        </View>
        <Item
          label="Activity"
          detail={book.rows.length + " transactions"}
          onPress={() => go({ name: "Activity" })}
        />
        {book.rows.slice(0, 3).map((r) => listed(r, go, book.hidden))}
        {jump("Settings", "Settings", book.name + " · Level " + (book.level ?? 3))}
      </>
    )
  else if (p.name === "Activity")
    content = (
      <>
        <Field
          accessibilityLabel="Search activity"
          placeholder="Search activity"
          value={q}
          onChangeText={Q}
        />
        <View style={layout.filters}>
          {["All", "Received", "Sent"].map((a) => (
            <Chip key={a} label={a} selected={filter === a} onPress={() => F(a)} />
          ))}
        </View>
        {(() => {
          const rows = book.rows.filter(
            (r) =>
              (filter === "All" || r.direction === (filter === "Sent" ? "out" : "in")) &&
              [r.peer, r.rail, r.method, r.phase]
                .join(" ")
                .toLowerCase()
                .includes(q.toLowerCase()),
          )
          return rows.length ? (
            rows.map((r) => listed(r, go, book.hidden))
          ) : (
            <Txt kind="sub">No matching transactions.</Txt>
          )
        })()}
        {jump("Reports")}
      </>
    )
  else if (p.name === "More")
    content = (
      <>
        {adv}
        {jump("Flashcard")}
        {jump("Top up")}
        {jump("Cash out")}
        {jump("Exchange")}
        {jump("Bitcoin price")}
        {jump("Rewards")}
        {jump("Contacts")}
        {jump("Settings")}
      </>
    )
  else if (p.name === "Settings")
    content = (
      <>
        {jump("Profile", "Profile", book.name)}
        {jump(
          "Account level",
          "Account level",
          "Level " + (book.level ?? 3) + " · Demo account",
        )}
        {adv}
        {section("Appearance")}
        <View style={layout.themeRow}>
          {(["system", "light", "dark"] as const).map((theme) => (
            <Chip
              key={theme}
              label={theme[0].toUpperCase() + theme.slice(1)}
              selected={theme === book.theme}
              onPress={() => change((b) => ({ ...b, theme }))}
            />
          ))}
        </View>
        <Item
          label="Display currency"
          detail={book.currency}
          onPress={() =>
            change((b) => ({ ...b, currency: b.currency === "USD" ? "JMD" : "USD" }))
          }
        />
        <Item
          label={book.hidden ? "Show balances" : "Hide balances"}
          onPress={() => change((b) => ({ ...b, hidden: !b.hidden }))}
        />
        {jump("Security")}
        {jump("Backup")}
        {jump("Bank accounts")}
        {jump("Payment tools")}
        {jump("Wallet preferences")}
        {jump("Wallet recovery")}
        {jump("Invite")}
        {jump("Support")}
        {section("Demo controls")}
        <Action secondary label="Reset demo" onPress={reset} />
        <Action secondary label="Exit demo" id="review-exit" onPress={exit} />
      </>
    )
  else if (paymentPages.has(p.name))
    content = (
      <PaymentPage
        key={stack.length + ":" + p.name + ":" + p.id}
        page={p}
        book={book}
        repo={repo}
        go={go}
        replace={replace}
        back={back}
      />
    )
  else
    content = (
      <Explore
        key={stack.length + ":" + p.name + ":" + p.peer}
        page={p}
        book={book}
        repo={repo}
        go={go}
      />
    )
  return (
    <KeyboardAvoidingView
      style={[layout.fill, { backgroundColor: c.bg }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={[layout.header, { borderColor: c.line }]}>
        {p.name === "Home" ? (
          <FlashLogo width={76} />
        ) : (
          <Pressable
            testID="review-back"
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => back()}
            style={layout.back}
          >
            <Text style={[layout.backText, { color: c.brand }]}>‹ Back</Text>
          </Pressable>
        )}
        <View style={[layout.demoTag, { backgroundColor: c.tint }]}>
          <Txt kind="tag">DEMO · SIMULATED FUNDS</Txt>
        </View>
      </View>
      <ScrollView
        ref={sc}
        keyboardShouldPersistTaps="handled"
        style={layout.fill}
        contentContainerStyle={layout.page}
      >
        {p.name === "Home" ? null : <Txt kind="title">{p.name}</Txt>}
        {failure ? <Txt kind="error">{failure}</Txt> : null}
        {content}
      </ScrollView>
      {tabs.some(([, n]) => n === p.name) ? (
        <View style={[layout.tabs, { backgroundColor: c.surface, borderColor: c.line }]}>
          {tabs.map(([name, n]) => (
            <Pressable
              key={n}
              testID={"review-tab-" + name}
              accessibilityRole="tab"
              accessibilityLabel={n}
              accessibilityState={{ selected: n === p.name }}
              style={[layout.tab, { backgroundColor: n === p.name ? c.tint : c.surface }]}
              onPress={() => U(n === "Home" ? [home] : [home, { name: n }])}
            >
              <TabArtwork name={name} focused={n === p.name} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  )
}
