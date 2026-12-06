import { layout } from "./layout"
import React, { useEffect, useRef, useState } from "react"
import { Share, View } from "react-native"
import Clipboard from "@react-native-clipboard/clipboard"
import { ActivityRow } from "@app/components/style-guide/activity-row"
import { UsdtReceiptHero } from "@app/screens/usdt-receive/usdt-receipt"
import TransferMethods from "@app/components/topup-cashout-flow/TransferMethods"
import QRCode from "react-native-qrcode-svg"
import {
  BitcoinCoin,
  CashCoin,
  LightningCoin,
  TetherCoin,
} from "@app/components/style-guide/coins"

import { Action, Chip, Field, Item, Txt } from "./controls"
import {
  advance,
  Book,
  display,
  demoRequest,
  Entry,
  parseAmount,
  Proposal,
  quote,
  receiptTitle,
  Route,
  submit,
  Wallet,
} from "./book"
import type { Nav, Page } from "./pages"
import type { DemoRepository } from "./repository"
import { showDemoFlight } from "./live"
export const walletName = {
  cash: "Cash wallet",
  bitcoin: "Bitcoin wallet",
  card: "Flashcard",
}
export const railName = {
  flash: "Flash",
  bitcoin: "Bitcoin on-chain",
  lightning: "Lightning",
  usdt: "USDT · Ethereum",
}
export const coin = (rail: Route, size = 38) =>
  rail === "usdt" ? (
    <TetherCoin size={size} />
  ) : rail === "bitcoin" ? (
    <BitcoinCoin size={size} />
  ) : rail === "lightning" ? (
    <LightningCoin size={size} />
  ) : (
    <CashCoin size={size} />
  )
export const section = (t: string) => <Txt kind="tag">{t.toUpperCase()}</Txt>
export const money = (r: Entry) =>
  r.rail === "usdt" ? (r.amount / 100).toFixed(2) + " USDT" : display(r.amount, r.wallet)
export const listed = (r: Entry, go: Nav, hidden = false) => (
  <ActivityRow
    key={r.id}
    testID={"review-row-" + r.id}
    route={r.rail}
    direction={r.direction}
    title={receiptTitle(r)}
    subtitle={r.phase === "Paid" ? new Date(r.time).toLocaleDateString() : r.phase}
    amount={money(r)}
    hidden={hidden}
    onPress={() => go({ name: "Receipt", id: r.id })}
  />
)
export function PaymentPage({
  page,
  book,
  repo,
  go,
  replace,
  back,
}: {
  page: Page
  book: Book
  repo: DemoRepository
  go: Nav
  replace: Nav
  back: () => void
}) {
  const [amount, A] = useState(""),
    [error, E] = useState(""),
    [wallet, W] = useState<Wallet>(page.wallet ?? "cash"),
    [search, S] = useState(""),
    [busy, B] = useState(false),
    [notice, N] = useState("")
  const held = useRef(false),
    here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  const name = page.name
  const openAmount = (draft: Omit<Proposal, "amount" | "wallet"> & { wallet?: Wallet }) =>
    go({ name: "Amount", id: book.next, wallet, ...draft })
  const rec = book.rows.find((r) => r.id === page.id)
  const change = async (fn: () => Promise<void>) => {
    if (held.current) return
    held.current = true
    B(true)
    E("")
    try {
      await fn()
    } catch (e) {
      E(e instanceof Error ? e.message : "Please try again.")
    } finally {
      // Only this invocation holds the submission lock until its finally block.
      // eslint-disable-next-line require-atomic-updates
      held.current = false
      if (here.current) B(false)
    }
  }
  if (name === "Send" || name === "Receive") {
    const receive = name === "Receive"
    const select = (rail: Route, peer: string) =>
      openAmount({
        method: receive ? "receive" : "send",
        rail,
        peer,
        wallet: rail === "usdt" ? "cash" : wallet,
      })
    return (
      <>
        {book.advanced ? (
          <View style={layout.row}>
            {(["cash", "bitcoin"] as const).map((k) => (
              <Chip
                key={k}
                label={walletName[k]}
                selected={wallet === k}
                onPress={() => W(k)}
              />
            ))}
          </View>
        ) : null}
        {receive ? (
          <>
            {section("Payment method")}
            {(
              ["lightning", "bitcoin", ...(wallet === "cash" ? ["usdt"] : [])] as Route[]
            ).map((r) => (
              <Item
                key={r}
                label={railName[r]}
                left={coin(r)}
                onPress={() => select(r, "Sample payer")}
              />
            ))}
          </>
        ) : (
          <>
            {section("Flash contacts")}
            <Field
              accessibilityLabel="Search contacts"
              placeholder="Find a sample contact"
              value={search}
              onChangeText={S}
            />
            {book.contacts
              .filter((c) => c.includes(search.toLowerCase()))
              .map((c) => (
                <Item
                  key={c}
                  label={c}
                  detail="Flash account"
                  left={coin("flash")}
                  onPress={() => select("flash", c)}
                />
              ))}
            {section("Sample destinations")}
            <Item
              label="Lightning invoice"
              left={coin("lightning")}
              onPress={() => select("lightning", "Sample Lightning invoice")}
            />
            <Item
              label="Bitcoin address"
              left={coin("bitcoin")}
              onPress={() => select("bitcoin", "Sample Bitcoin address")}
            />
          </>
        )}
      </>
    )
  }
  if (name === "Top up" || name === "Cash out") {
    const inc = name === "Top up"
    const names = inc
      ? ["Debit or credit card", "Local bank transfer", "International bank transfer"]
      : ["JMD bank account", "International bank account"]
    return (
      <>
        <TransferMethods
          title="Choose a method"
          pendingLabel="Checking"
          options={names.map((title, i) => ({
            title,
            id: "review-method-" + i,
            icon: title.includes("card")
              ? "contactlessCard"
              : title.includes("International")
              ? "globe"
              : "bank",
            onPress: () =>
              openAmount({
                method: inc ? "topup" : "cashout",
                rail: "flash",
                peer: title,
                wallet: "cash",
              }),
          }))}
        />
        <Item
          label="Linked bank accounts"
          onPress={() => go({ name: "Bank accounts" })}
        />
      </>
    )
  }
  if (name === "Exchange")
    return (
      <>
        {section("Choose direction")}
        <Item
          label="Cash to Bitcoin"
          left={coin("bitcoin")}
          onPress={() =>
            openAmount({
              method: "convert",
              rail: "bitcoin",
              peer: "Bitcoin wallet",
              wallet: "cash",
              other: "bitcoin",
            })
          }
        />
        <Item
          label="Bitcoin to cash"
          left={coin("flash")}
          onPress={() =>
            openAmount({
              method: "convert",
              rail: "bitcoin",
              peer: "Cash wallet",
              wallet: "bitcoin",
              other: "cash",
            })
          }
        />
        <Txt kind="sub">Sample rate · 1 US cent = 10 sats</Txt>
      </>
    )
  if (name === "Amount" || name === "Approve") {
    const p: Proposal = {
      method: page.method!,
      wallet: page.wallet!,
      rail: page.rail!,
      amount: name === "Amount" ? parseAmount(amount, page.wallet!) : page.amount!,
      peer: page.peer!,
      other: page.other,
    }
    if (name === "Amount")
      return (
        <>
          {section(railName[p.rail])}
          <Item label={p.peer} detail={walletName[p.wallet]} left={coin(p.rail)} />
          <Field
            key="amount"
            accessibilityLabel="Amount"
            testID="review-amount"
            value={amount}
            onChangeText={(s) => {
              A(s)
              E("")
            }}
            keyboardType={p.wallet === "cash" ? "decimal-pad" : "number-pad"}
            placeholder={p.wallet === "cash" ? "0.00" : "0"}
            maxLength={12}
          />
          <Txt kind="sub">
            {p.rail === "usdt"
              ? "USDT on Ethereum"
              : p.wallet === "cash"
              ? "Amount in USD"
              : "Amount in sats"}
          </Txt>
          <View style={layout.row}>
            {(p.wallet === "cash" ? ["1.25", "5", "10"] : ["100", "500", "1000"]).map(
              (a) => (
                <Chip
                  key={a}
                  label={a}
                  onPress={() => {
                    A(a)
                    E("")
                  }}
                />
              ),
            )}
          </View>
          {error ? <Txt kind="error">{error}</Txt> : null}
          <Action
            label="Review"
            id="review-quote"
            disabled={!p.amount}
            onPress={() => {
              try {
                quote(book, p)
                go({ ...page, name: "Approve", amount: p.amount })
              } catch (e) {
                E((e as Error).message)
              }
            }}
          />
        </>
      )
    let q
    try {
      q = quote(book, p)
    } catch (e) {
      return (
        <>
          <Txt kind="error">{(e as Error).message}</Txt>
          <Action label="Go back" onPress={back} />
        </>
      )
    }
    return (
      <>
        {section(p.method === "receive" ? "Request" : "Review payment")}
        <Txt kind="amount">{display(p.amount, p.wallet)}</Txt>
        <Item label={p.peer} detail={railName[p.rail]} />
        <Item label="Fee" detail={display(q.fee, p.wallet)} />
        {q.otherAmount && p.other ? (
          <Item label="You receive" detail={display(q.otherAmount, p.other)} />
        ) : null}
        <Item
          label={q.direction === "out" ? "Total debit" : "Wallet credit"}
          detail={display(p.amount + q.fee, p.wallet)}
        />
        <Txt kind="sub">Only demo balances change.</Txt>
        {error ? <Txt kind="error">{error}</Txt> : null}
        <Action
          label={p.method === "receive" ? "Show demo QR" : "Confirm"}
          id="review-confirm"
          disabled={busy}
          onPress={() =>
            change(async () => {
              await repo.change((b) => submit(b, p, { id: page.id!, now: Date.now() }))
              replace({ name: "Receipt", id: page.id })
            })
          }
        />
      </>
    )
  }
  if (!rec) return <Txt>Receipt unavailable.</Txt>
  const r = rec
  const move = (a: "detect" | "settle" | "cancel") =>
    change(() => repo.change((b) => advance(b, r.id, a)))
  return (
    <>
      {r.rail === "usdt" && (r.phase === "Payment detected" || r.phase === "Paid") ? (
        <UsdtReceiptHero
          stage={r.phase === "Paid" ? "PAID" : "DETECTED"}
          amountMinor={r.amount}
          hidden={book.hidden}
        />
      ) : (
        <>
          {section(r.phase)}
          <Txt kind="amount" testID="review-receipt-amount">
            {book.hidden ? "••••" : money(r)}
          </Txt>
        </>
      )}
      <Txt kind="strong">{receiptTitle(r)}</Txt>
      {r.method === "receive" && r.phase === "Waiting" ? (
        <View style={layout.qr}>
          <QRCode value={demoRequest(r)} size={148} />
        </View>
      ) : null}
      {r.method === "receive" && r.phase === "Waiting" ? (
        <View style={layout.row}>
          <Chip
            label="Copy demo request"
            onPress={() => {
              Clipboard.setString(demoRequest(r))
              N("Sample request copied.")
            }}
          />
          <Chip
            label="Share demo request"
            onPress={() => {
              Share.share({
                message: "Sample only · " + demoRequest(r),
              }).catch(() => N("Sharing unavailable."))
            }}
          />
        </View>
      ) : null}
      <Item label="Status" detail={r.phase} id="review-receipt-status" />
      <Item label={r.direction === "in" ? "From" : "To"} detail={r.peer} />
      <Item label="Network" detail={railName[r.rail]} />
      <Item label="Fee" detail={display(r.fee, r.wallet)} />
      {r.other && r.otherAmount ? (
        <Item label="Received" detail={display(r.otherAmount, r.other)} />
      ) : null}
      <Item
        label="Receipt"
        detail={"DEMO-" + r.id + " · " + new Date(r.time).toLocaleDateString()}
      />
      {error ? <Txt kind="error">{error}</Txt> : null}
      {notice ? <Txt kind="sub">{notice}</Txt> : null}
      {r.method === "receive" && r.phase === "Waiting" ? (
        <>
          <Action
            label="Simulate payment"
            id="review-detect"
            disabled={busy}
            onPress={() => move("detect")}
          />
          <Action secondary label="Cancel request" onPress={() => move("cancel")} />
        </>
      ) : null}
      {r.phase === "Payment detected" ? (
        <Action
          label="Simulate wallet credit"
          id="review-settle"
          disabled={busy}
          onPress={() => move("settle")}
        />
      ) : null}
      {r.method === "receive" &&
      (r.rail === "usdt" || r.rail === "bitcoin") &&
      r.phase !== "Paid" &&
      r.phase !== "Canceled" ? (
        <Action
          secondary
          label={r.following ? "Following on lock screen" : "Follow on lock screen"}
          disabled={Boolean(r.following)}
          onPress={() =>
            change(async () => {
              await showDemoFlight(r, book.hidden)
              await repo.change((b) => ({
                ...b,
                rows: b.rows.map((x) => (x.id === r.id ? { ...x, following: true } : x)),
              }))
              N("Following this demo receipt on your device.")
            })
          }
        />
      ) : null}
      <Action
        secondary
        label="Home"
        id="review-receipt-home"
        onPress={() => go({ name: "Home" })}
      />
    </>
  )
}
