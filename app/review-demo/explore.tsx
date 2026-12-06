import { layout } from "./layout"
import React, { useState } from "react"
import { Image, Share, View, useWindowDimensions } from "react-native"
import Svg, { Circle, Path, Rect, Polyline, Text as Label } from "react-native-svg"
import { FlashcardV2Art } from "@app/components/flashcard-v2-art/flashcard-v2-art"
import { balances, Book, display, demoRequest, reportCsv, submit } from "./book"
import { Action, Chip, Field, Item, Txt, useColors } from "./controls"
import { coin, section } from "./payments"
import { DemoScanner } from "./scanner"
import { Directory } from "./directory"
import { ToolsPage, toolNames } from "./tools-page"
import type { Nav, Page } from "./pages"
import type { DemoRepository } from "./repository"
const places = [
  { name: "Blue Café", tag: "Café · Kingston", user: "@bluecafe", x: 108, y: 105 },
  { name: "Market Garden", tag: "Groceries · Kingston", user: "@garden", x: 204, y: 65 },
  { name: "Harbour Books", tag: "Bookshop · Kingston", user: "@harbour", x: 64, y: 60 },
]
export function Explore({
  page,
  book,
  repo,
  go,
}: {
  page: Page
  book: Book
  repo: DemoRepository
  go: Nav
}) {
  const [value, V] = useState(""),
    [msg, M] = useState(""),
    [selected, X] = useState(""),
    [zoom, Z] = useState(false),
    [range, R] = useState(0),
    [stage, S] = useState(0)
  const c = useColors(),
    w = Math.min(useWindowDimensions().width - 76, 320)
  const change = (fn: (b: Book) => Book) =>
    repo.change(fn).catch(() => M("Could not save. Try again."))
  const jump = (name: Page["name"], label?: string, detail?: string) => (
    <Item key={name} label={label ?? name} detail={detail} onPress={() => go({ name })} />
  )
  const info = msg ? <Txt kind="sub">{msg}</Txt> : null
  if (toolNames.has(page.name)) return <ToolsPage {...{ page, book, repo, go }} />
  if (page.name === "Flashcard") {
    const oper = (method: "card-load" | "card-pay", peer: string) =>
      go({
        name: "Amount",
        id: book.next,
        method,
        wallet: method === "card-load" ? "cash" : "card",
        other: method === "card-load" ? "card" : undefined,
        rail: "flash",
        peer,
      })
    return (
      <>
        <View style={layout.center}>
          {book.card === "Fedimint" ? (
            <Image
              accessibilityLabel="Blue Fedimint demo card"
              resizeMode="contain"
              style={{ width: w, height: w * 0.63 }}
              source={require("@app/assets/images/fedimint-card-front.png")}
            />
          ) : (
            <FlashcardV2Art
              width={w}
              design={book.card === "Doctor Bird" ? "FL2" : "FL1"}
              accessibilityLabel={book.card + " demo card"}
            />
          )}
        </View>
        <Txt kind="tag">Preview card artwork</Txt>
        <View style={layout.chipRow}>
          {(["Doctor Bird", "Cashu", "Fedimint"] as const).map((card) => (
            <Chip
              key={card}
              label={card}
              selected={book.card === card}
              onPress={() => change((b) => ({ ...b, card }))}
            />
          ))}
        </View>
        {jump("Card tools")}
        <Item label="Card balance" detail={display(balances(book).card, "card")} />
        <Item
          label="Simulate a card tap"
          detail={book.cardReady ? "Card is set up" : "Unprovisioned sample"}
          onPress={() =>
            M(
              book.cardReady
                ? "Sample card recognized · " + display(balances(book).card, "card")
                : "Choose Set up sample card.",
            )
          }
        />
        {book.cardReady ? (
          <>
            <Action
              label="Top up card"
              onPress={() => oper("card-load", "Sample Flashcard")}
            />
            <Action
              secondary
              label="Pay with card"
              onPress={() => oper("card-pay", "@bluecafe")}
            />
            <Item
              label="Try new-card setup"
              onPress={() => change((b) => ({ ...b, cardReady: false }))}
            />
          </>
        ) : (
          <Action
            label="Set up sample card"
            onPress={() => {
              change((b) => ({ ...b, cardReady: true }))
              M("Sample card set up on this device.")
            }}
          />
        )}
        {info}
      </>
    )
  }
  if (page.name === "Scan")
    return (
      <>
        <DemoScanner
          scan={(text) => {
            if (text === "FLASH-DEMO/STATIC/FLASHREVIEW") {
              go({ name: "Receive" })
              return true
            }
            const r = book.rows.find(
              (x) => x.method === "receive" && demoRequest(x) === text,
            )
            if (!r) return false
            go({ name: "Receipt", id: r.id })
            return true
          }}
        />
        <Txt kind="sub">Or choose a sample without using the camera.</Txt>
        {(
          ["Flash username", "Lightning invoice", "Bitcoin address", "Flashcard"] as const
        ).map((label, i) => (
          <Item
            key={label}
            label={label}
            onPress={() =>
              i === 3
                ? go({ name: "Flashcard" })
                : go({
                    name: "Amount",
                    method: "send",
                    id: book.next,
                    rail: (["flash", "lightning", "bitcoin"] as const)[i as 0 | 1 | 2],
                    wallet: "cash",
                    peer: i === 0 ? "@maya" : "Sample " + label,
                  })
            }
          />
        ))}
      </>
    )
  if (page.name === "Contacts")
    return (
      <>
        <Field
          accessibilityLabel="Sample contact"
          value={value}
          onChangeText={V}
          placeholder="Find or add a sample username"
        />
        {book.contacts
          .filter((s) => s.includes(value.toLowerCase().trim()))
          .map((p) => (
            <Item
              key={p}
              label={p}
              detail="Send a demo payment"
              onPress={() =>
                go({
                  name: "Amount",
                  method: "send",
                  rail: "flash",
                  wallet: "cash",
                  peer: p,
                  id: book.next,
                })
              }
            />
          ))}
        <Action
          secondary
          label="Add contact"
          onPress={() => {
            const n = "@" + value.trim().toLowerCase().replace(/^@/, "")
            if (!/^@[a-z0-9_]{3,24}$/.test(n)) {
              M("Use 3–24 letters, digits or underscores.")
              return
            }
            change((b) => ({ ...b, contacts: [...new Set([...b.contacts, n])] }))
            V("")
            M("Contact saved in demo.")
          }}
        />
        {info}
      </>
    )
  if (page.name === "Chat")
    return (
      <>
        {jump("Community")}
        {section("Sample conversation")}
        <Item label="@maya" detail="Hi! Try sending me a demo payment." />
        {book.messages.map((s, i) => (
          <Item key={i} label="You" detail={s} />
        ))}
        <Field
          placeholder="Message @maya"
          accessibilityLabel="Demo message"
          maxLength={160}
          value={value}
          onChangeText={V}
        />
        <Action
          label="Send message"
          disabled={!value.trim()}
          onPress={() => {
            const text = value.trim()
            V("")
            change((b) => ({ ...b, messages: [...b.messages, text].slice(-80) }))
          }}
        />
        <Txt kind="sub">Stays on this device.</Txt>
        {jump("Contacts")}
      </>
    )
  if (page.name === "World map") return <Directory />
  if (page.name === "Map") {
    const list = places.filter((p) =>
      (p.name + " " + p.tag).toLowerCase().includes(value.toLowerCase()),
    )
    return (
      <>
        {jump("World map", "Browse worldwide BTC Map")}
        <Field
          accessibilityLabel="Search demo merchants"
          placeholder="Find a merchant"
          value={value}
          onChangeText={V}
        />
        <View style={[layout.merchantMap, { backgroundColor: c.tint }]}>
          <Svg width="100%" height={180} viewBox={zoom ? "40 35 180 100" : "0 0 300 160"}>
            <Rect width={300} height={160} fill={c.tint} />
            <Path d="M0 140 Q62 80 127 135 T300 110 V160 H0Z" fill="#72afc0" />
            {[
              "M-5 30L280 125",
              "M0 78L270 32",
              "M35 0L90 143",
              "M135 0L128 135",
              "M220 0L175 156",
            ].map((d) => (
              <Path key={d} d={d} stroke={c.surface} strokeWidth={7} />
            ))}
            {list.map((p) => (
              <Circle
                key={p.user}
                cx={p.x}
                cy={p.y}
                r={selected === p.user ? 9 : 6}
                fill={c.brand}
                stroke={c.surface}
                strokeWidth={2}
                onPress={() => X(p.user)}
              />
            ))}
            <Label x={15} y={151} fill="#102c35" fontSize={9}>
              Kingston · sample merchants
            </Label>
          </Svg>
        </View>
        <Chip
          label={zoom ? "Zoom out" : "Zoom in"}
          selected={zoom}
          onPress={() => Z(!zoom)}
        />
        {list.length ? (
          list.map((p) => (
            <Item
              key={p.user}
              label={p.name}
              detail={p.tag}
              onPress={() => go({ name: "Merchant", peer: p.user })}
            />
          ))
        ) : (
          <Txt kind="sub">No matching demo merchants.</Txt>
        )}
      </>
    )
  }
  if (page.name === "Merchant") {
    const p = places.find((p) => p.user === page.peer) ?? places[0]
    return (
      <>
        <Txt kind="title">{p.name}</Txt>
        <Txt>{p.tag}</Txt>
        <Item label="Accepts Flash" detail={p.user} left={coin("flash")} />
        <Action
          label="Pay merchant"
          onPress={() =>
            go({
              name: "Amount",
              method: "send",
              wallet: "cash",
              rail: "flash",
              peer: p.user,
              id: book.next,
            })
          }
        />
      </>
    )
  }
  if (page.name === "Bitcoin price") {
    const periods = ["1D", "1W", "1M", "1Y"],
      prices = ["$100,000", "$98,400", "$94,000", "$81,000"],
      lines = [
        "0,98 25,82 45,90 73,62 109,71 128,49 154,57 189,30 217,44 254,15",
        "0,95 24,110 59,80 88,91 115,52 141,60 181,42 210,49 254,19",
        "0,115 41,99 69,72 99,87 128,48 176,41 213,34 254,11",
        "0,120 30,111 69,98 98,103 143,67 173,49 200,70 254,12",
      ]
    return (
      <>
        {section("Sample price history")}
        <Txt kind="amount">{prices[range]}</Txt>
        <Svg width="100%" height={150} viewBox="0 0 256 136">
          <Polyline
            points={lines[range]}
            fill="none"
            stroke={c.brand}
            strokeWidth={4}
            strokeLinejoin="round"
          />
        </Svg>
        <View style={layout.rangeRow}>
          {periods.map((x, i) => (
            <Chip key={x} label={x} selected={i === range} onPress={() => R(i)} />
          ))}
        </View>
        <Txt kind="sub">Illustrative prices. Demo exchanges use a fixed rate.</Txt>
        {jump("Exchange")}
      </>
    )
  }
  if (page.name === "Rewards" || page.name === "Learn" || page.name === "Cashback")
    return (
      <>
        {section("Learn and earn")}
        <Item
          label="What keeps your wallet safe?"
          detail={
            book.earned
              ? "Completed · reward in Activity"
              : "One sample lesson · earn 100 sats"
          }
        />
        {book.earned ? (
          jump("Activity", "View activity")
        ) : (
          <>
            <Txt>Who should you share your recovery words with?</Txt>
            <Chip
              label="Only me"
              selected={selected === "me"}
              onPress={() => {
                X("me")
                M("")
              }}
            />
            <Chip
              label="Anyone who asks"
              selected={selected === "anyone"}
              onPress={() => {
                X("anyone")
                M("Keep recovery words private.")
              }}
            />
            <Action
              label="Claim demo reward"
              disabled={selected !== "me"}
              onPress={() => {
                const id = book.next
                repo
                  .change((b) =>
                    submit(
                      b,
                      {
                        method: "reward",
                        wallet: "bitcoin",
                        rail: "flash",
                        amount: 100,
                        peer: "Flash rewards",
                      },
                      { id, now: Date.now() },
                    ),
                  )
                  .then(() => go({ name: "Receipt", id }))
                  .catch(() => M("Already claimed."))
              }}
            />
          </>
        )}
        {info}
      </>
    )
  if (page.name === "Bank accounts")
    return (
      <>
        <Item label="Sample local account" detail={book.bank ?? "JMD · ending 0101"} />
        <Action
          secondary
          label={book.bank ? "Remove added sample bank" : "Link another sample bank"}
          onPress={() =>
            change((b) => ({ ...b, bank: b.bank ? undefined : "JMD · ending 0112" }))
          }
        />
        <Item label="Sample international account" detail="USD · ending 0110" />
        {jump("Top up")}
        {jump("Cash out")}
        <Txt kind="sub">No real bank details are used.</Txt>
      </>
    )
  if (page.name === "Backup")
    return (
      <>
        <Txt kind="sub">Practice backup without revealing or creating a wallet seed.</Txt>
        {stage === 0 ? (
          <Action label="Start practice" onPress={() => S(1)} />
        ) : stage === 1 ? (
          <>
            <Item label="Practice sequence" detail="FLASH • DEMO • ONLY" />
            <Action label="I saved the sample" onPress={() => S(2)} />
          </>
        ) : stage === 2 ? (
          <>
            <Txt>Choose the middle word.</Txt>
            {["ONLY", "DEMO", "FLASH"].map((x) => (
              <Chip
                label={x}
                key={x}
                onPress={() => {
                  if (x === "DEMO") {
                    change((b) => ({ ...b, backupDone: true }))
                    S(3)
                    M("")
                  } else M("Try again.")
                }}
              />
            ))}
          </>
        ) : (
          <Item
            label="Practice backup verified"
            detail="No real recovery words were created."
          />
        )}
        {info}
      </>
    )
  if (page.name === "Security")
    return (
      <>
        <Item
          label="Practice app lock"
          detail={stage ? "Locked in demo" : "Lock the sample wallet"}
          onPress={() => {
            S(1)
            M("")
          }}
        />
        {stage ? (
          <>
            <Field
              placeholder="Demo code"
              accessibilityLabel="Demo unlock code"
              keyboardType="number-pad"
              value={value}
              maxLength={6}
              onChangeText={V}
            />
            <Action
              label="Unlock sample"
              onPress={() => {
                if (value === "000000") {
                  S(0)
                  V("")
                  M("Sample unlocked.")
                } else M("Incorrect demo code.")
              }}
            />
          </>
        ) : null}
        {jump("Backup")}
        {info}
      </>
    )
  if (page.name === "Profile")
    return (
      <>
        <Item
          label="@flashreview"
          detail={"Level " + (book.level ?? 3) + " · Demo customer"}
        />
        <Field
          accessibilityLabel="Demo display name"
          value={selected || value}
          placeholder={book.name}
          maxLength={40}
          onChangeText={(v) => {
            X("")
            V(v)
          }}
        />
        <Action
          label="Save display name"
          disabled={!value.trim()}
          onPress={() => {
            change((b) => ({ ...b, name: value.trim() }))
            M("Saved in demo.")
          }}
        />
        {jump("Account level")}
        {jump("Contacts")}
        {info}
      </>
    )
  if (page.name === "Invite")
    return (
      <>
        <Item label="Your demo invite" detail="FLASH-DEMO/INVITE/FLASHREVIEW" />
        <Txt kind="sub">Sample invites only work inside the demo.</Txt>
        <Action
          label="Preview invitation"
          onPress={() => M("You’re invited to try Flash with @flashreview.")}
        />
        {info}
      </>
    )
  if (page.name === "Reports") {
    const paid = book.rows.filter((r) => r.phase === "Paid" && r.wallet === "cash")
    return (
      <>
        {section("Sample activity report")}
        <Action
          secondary
          label="Export sample CSV"
          onPress={() =>
            Share.share({ message: reportCsv(book) }).catch(() =>
              M("Could not open sharing."),
            )
          }
        />
        {info}
        {(["in", "out"] as const).map((d) => (
          <Item
            key={d}
            label={d === "in" ? "Cash received" : "Cash sent"}
            detail={display(
              paid.filter((r) => r.direction === d).reduce((n, r) => n + r.amount, 0),
              "cash",
            )}
          />
        ))}
        {jump("Activity")}
      </>
    )
  }
  if (page.name === "Support")
    return (
      <>
        <Item label="Contact support" detail="Practice a support request" />
        {book.support && <Item label="Last sample request" detail={book.support} />}
        <Field
          placeholder="Describe a sample issue"
          accessibilityLabel="Sample support request"
          value={value}
          onChangeText={V}
          maxLength={200}
        />
        <Action
          label="Save sample request"
          disabled={!value.trim()}
          onPress={() => {
            const support = value.trim()
            repo
              .change((b) => ({ ...b, support }))
              .then(() => {
                M("Saved on this device.")
                V("")
              })
              .catch(() => M("Could not save. Try again."))
          }}
        />
        {info}
      </>
    )
  return null
}
