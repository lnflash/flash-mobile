import { layout } from "./layout"
import React, { useState } from "react"
import { Share, View } from "react-native"
import QRCode from "react-native-qrcode-svg"
import { Action, Chip, Field, Item, Txt } from "./controls"
import { attemptSampleCard, balances, display, type Book } from "./book"
import type { DemoRepository } from "./repository"
import type { Nav, Page, PageName } from "./pages"
export const toolNames = new Set<PageName>([
  "Card tools",
  "Community",
  "Account level",
  "Payment tools",
  "Wallet preferences",
  "Wallet recovery",
])
export function ToolsPage({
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
  const [stage, stageTo] = useState(0),
    [value, set] = useState(""),
    [msg, tell] = useState("")
  const save = (fn: (b: Book) => Book, note = "Saved in demo.") =>
    repo
      .change(fn)
      .then(() => tell(note))
      .catch(() => tell("Could not save. Try again."))
  const item = (label: string, detail: string, act: () => void) => (
    <Item label={label} detail={detail} onPress={act} />
  )
  const jump = (name: PageName) => <Item label={name} onPress={() => go({ name })} />
  let body
  if (page.name === "Card tools") {
    const tries = book.cardTries ?? 3
    body = (
      <>
        <Item
          label="Sample card"
          detail={display(balances(book).card, "card") + " · " + tries + " PIN tries"}
        />
        {item("Test a successful PIN", "Use a sample PIN", () =>
          save(
            (b) => attemptSampleCard(b, true),
            tries ? "Sample PIN accepted." : "Card blocked. Reset the sample PIN.",
          ),
        )}
        {item("Test a wrong PIN", "Use up one sample attempt", () =>
          save((b) => attemptSampleCard(b, false), "Sample PIN rejected."),
        )}
        {item(
          "Reset sample PIN",
          "Recover the demo card and restore three attempts",
          () =>
            save(
              (b) => ({ ...b, cardTries: 3, pinChanged: true }),
              "New sample PIN set. Three tries remain.",
            ),
        )}
        <Txt kind="tag">Per-payment limit</Txt>
        <View style={layout.chipRow}>
          {[0, 100, 500].map((x) => (
            <Chip
              key={x}
              label={x ? x + " sats" : "No limit"}
              selected={(book.cardLimit ?? 0) === x}
              onPress={() => save((b) => ({ ...b, cardLimit: x || undefined }))}
            />
          ))}
        </View>
        {item(
          "Tidy sample notes",
          book.tidy ? "Consolidated" : "Combine notes without changing the balance",
          () =>
            save((b) => ({ ...b, tidy: true }), "Notes consolidated. Balance unchanged."),
        )}
        {jump("Flashcard")}
      </>
    )
  } else if (page.name === "Account level") {
    const level = book.level ?? 3
    body = (
      <>
        <Item
          label={"Level " + level}
          detail={
            level === 3
              ? "Business · sample bank linked"
              : level === 0
              ? "Trial"
              : "Verified · sample individual"
          }
        />
        {stage === 0 ? (
          <>
            <Action
              label="Try sample onboarding"
              onPress={() => {
                stageTo(1)
                tell("")
              }}
            />
            <Txt kind="sub">Use fictional information throughout.</Txt>
          </>
        ) : stage === 1 ? (
          <>
            <Item label="Choose account type" detail="Use a sample profile" />
            <Action
              label="Individual"
              onPress={() => {
                set("individual")
                stageTo(2)
              }}
            />
            <Action
              secondary
              label="Business"
              onPress={() => {
                set("business")
                stageTo(2)
              }}
            />
          </>
        ) : stage === 2 ? (
          <>
            <Item
              label="Review sample identity"
              detail="Avery Sample · Jamaica · fictional ID ending 0110"
            />
            {value === "business" && (
              <Item
                label="Sample business"
                detail="Example Market · fictional bank ending 0101"
              />
            )}
            <Action
              label="Verify sample information"
              onPress={() => {
                save(
                  (b) => ({ ...b, level: value === "business" ? 3 : 2 }),
                  "Sample verification complete.",
                )
                stageTo(0)
              }}
            />
          </>
        ) : null}
        {item(
          "Preview a trial account",
          "Practice upgrading from the starting tier",
          () => {
            save((b) => ({ ...b, level: 0 }), "Sample trial opened.")
            stageTo(1)
          },
        )}
      </>
    )
  } else if (page.name === "Wallet preferences") {
    body = (
      <>
        <Item
          label="Default wallet"
          detail={book.defaultWallet === "bitcoin" ? "Bitcoin" : "Cash"}
        />
        <Chip
          label="Use cash"
          onPress={() => save((b) => ({ ...b, defaultWallet: "cash" }))}
        />
        <Chip
          label="Use Bitcoin"
          onPress={() =>
            save((b) => ({ ...b, defaultWallet: "bitcoin", advanced: true }))
          }
        />
        {item("Payment notifications", book.notices === false ? "Off" : "On", () =>
          save((b) => ({ ...b, notices: b.notices === false })),
        )}
        {item(
          "Email sign-in method",
          book.emailLinked
            ? "reviewer@example.invalid · sample verified"
            : "No sample email linked",
          () => save((b) => ({ ...b, emailLinked: !b.emailLinked })),
        )}
        <Item label="Phone sign-in" detail="+1 876-555-0110 · demo only" />
        {jump("Security")}
      </>
    )
  } else if (page.name === "Wallet recovery") {
    body = (
      <>
        <Txt kind="sub">
          Practice restoring an example wallet. Never enter actual recovery words.
        </Txt>
        {stage === 0 ? (
          <Action label="Choose sample backup" onPress={() => stageTo(1)} />
        ) : stage === 1 ? (
          <>
            <Item label="Example backup" detail="Flash Reviewer · local demo" />
            <Action
              label="Restore sample wallet"
              onPress={() => {
                stageTo(2)
                save(
                  (b) => ({ ...b, backupDone: true }),
                  "Sample restored. Your demo transactions are still here.",
                )
              }}
            />
          </>
        ) : (
          jump("Activity")
        )}
        {jump("Backup")}
      </>
    )
  } else if (page.name === "Payment tools") {
    const request = "FLASH-DEMO/STATIC/FLASHREVIEW"
    body = (
      <>
        <Item label="Sample payment address" detail="flashreview@example.invalid" />
        <View style={layout.staticQr}>
          <QRCode value={request} size={140} />
        </View>
        <Action
          secondary
          label="Share sample QR text"
          onPress={() =>
            Share.share({ message: request }).catch(() => tell("Sharing unavailable."))
          }
        />
        <Item
          label="Limits"
          detail="Sample purchases are limited to the available demo balance."
        />
        {item(
          "Merchant checkout",
          book.posEnabled ? "Sample checkout on" : "Set up a sample point of sale",
          () => save((b) => ({ ...b, posEnabled: !b.posEnabled })),
        )}
        {book.posEnabled && jump("Receive")}
        {jump("Reports")}
      </>
    )
  } else {
    body = (
      <>
        <Txt kind="tag">Sample community</Txt>
        <Item label="@bluecafe" detail="Opening our doors in Kingston today." />
        {item(
          book.liked ? "Liked" : "Like sample post",
          "Only visible in this demo",
          () => save((b) => ({ ...b, liked: !b.liked })),
        )}
        {(book.feed ?? []).map((post, i) => (
          <Item key={i} label="@flashreview" detail={post} />
        ))}
        <Field
          accessibilityLabel="Sample post"
          placeholder="Write a sample post"
          value={value}
          maxLength={200}
          onChangeText={set}
        />
        <Action
          label="Post in demo"
          disabled={!value.trim()}
          onPress={() => {
            const text = value.trim()
            save(
              (b) => ({ ...b, feed: [...(b.feed ?? []), text].slice(-50) }),
              "Saved locally.",
            )
            set("")
          }}
        />
        {jump("Chat")}
      </>
    )
  }
  return (
    <>
      {body}
      {msg ? <Txt kind="sub">{msg}</Txt> : null}
    </>
  )
}
