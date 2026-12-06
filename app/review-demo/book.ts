// The review wallet is an offline sample. Nothing in this module can sign a payment.
export const DEMO_PHONE = "+18765550110"
export const DEMO_CODE = "000000"
export const DEMO_STORE = "flash.review-demo.wallet.v1"
export const demoPhone = (text: string) => {
  if (!/^[+\d\s().-]+$/.test(text)) return false
  const n = text.replace(/[\s().-]/g, "")
  return n === DEMO_PHONE || n === DEMO_PHONE.slice(1) || n === DEMO_PHONE.slice(2)
}
export const demoAccess = (phone: string, code: string) =>
  demoPhone(phone) && code === DEMO_CODE
export type Wallet = "cash" | "bitcoin" | "card"
export type Route = "flash" | "lightning" | "bitcoin" | "usdt"
export type Method =
  | "send"
  | "receive"
  | "topup"
  | "cashout"
  | "convert"
  | "card-load"
  | "card-pay"
  | "reward"
export type Phase = "Waiting" | "Payment detected" | "Paid" | "Canceled"
export type Entry = {
  id: number
  method: Method
  wallet: Wallet
  rail: Route
  direction: "in" | "out"
  amount: number
  fee: number
  peer: string
  time: number
  phase: Phase
  following?: boolean
  other?: Wallet
  otherAmount?: number
}
export type Book = {
  version: 1
  next: number
  rows: Entry[]
  advanced: boolean
  hidden: boolean
  theme: "system" | "light" | "dark"
  currency: "USD" | "JMD"
  contacts: string[]
  name: string
  messages: string[]
  earned: boolean
  card: "Doctor Bird" | "Cashu" | "Fedimint"
  cardTries?: number
  cardLimit?: number
  tidy?: boolean
  bank?: string
  level?: 0 | 1 | 2 | 3
  defaultWallet?: "cash" | "bitcoin"
  notices?: boolean
  backupDone?: boolean
  emailLinked?: boolean
  posEnabled?: boolean
  feed?: string[]
  liked?: boolean
  pinChanged?: boolean
  support?: string
  cardReady: boolean
}
export const DEMO_SATS_PER_CENT = 10
const base = { cash: 5000, bitcoin: 25000, card: 2500 }
function row({
  id,
  time,
  amount,
  peer,
  direction,
}: Pick<Entry, "id" | "time" | "amount" | "peer" | "direction">): Entry {
  return {
    id,
    time,
    method: direction === "in" ? "receive" : "send",
    wallet: "cash",
    rail: "flash",
    direction,
    amount,
    fee: 0,
    peer,
    phase: "Paid",
  }
}
export function fresh(now: number): Book {
  return {
    version: 1,
    next: 3,
    advanced: false,
    hidden: false,
    theme: "system",
    currency: "USD",
    contacts: ["@maya", "@bluecafe"],
    name: "Flash Reviewer",
    messages: [],
    earned: false,
    card: "Doctor Bird",
    cardReady: true,
    rows: [
      row({
        id: 2,
        time: now - 3600000,
        amount: 375,
        peer: "@bluecafe",
        direction: "out",
      }),
      row({ id: 1, time: now - 86400000, amount: 1500, peer: "@maya", direction: "in" }),
    ],
  }
}
export function balances(book: Book) {
  const b = { ...base }
  for (const r of book.rows)
    if (r.phase === "Paid") {
      b[r.wallet] += r.direction === "in" ? r.amount : -(r.amount + r.fee)
      if (r.other && r.otherAmount) b[r.other] += r.otherAmount
    }
  return b
}
export function display(n: number, w: Wallet, currency: "USD" | "JMD" = "USD") {
  if (w !== "cash") return n.toLocaleString("en-US") + " sats"
  return (
    (currency === "JMD" ? "J$" : "$") +
    ((currency === "JMD" ? n * 155 : n) / 100).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  )
}
export function parseAmount(s: string, w: Wallet) {
  const v = s.trim()
  if (!(w === "cash" ? /^(?:\d{1,7}(?:\.\d{0,2})?|\.\d{1,2})$/ : /^\d{1,9}$/).test(v))
    return 0
  const [whole, frac = ""] = v.split(".")
  const n =
    w === "cash" ? Number(whole) * 100 + Number(frac.padEnd(2, "0")) : Number(whole)
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}
export type Proposal = Pick<Entry, "method" | "wallet" | "rail" | "amount" | "peer"> & {
  other?: Wallet
}
export function quote(book: Book, p: Proposal) {
  if (!Number.isSafeInteger(p.amount) || p.amount <= 0) throw Error("Enter an amount.")
  if (!p.peer.trim() || p.peer.length > 80) throw Error("Choose a sample recipient.")
  const direction: "in" | "out" = ["receive", "topup", "reward"].includes(p.method)
    ? "in"
    : "out"
  const fee =
    p.rail === "bitcoin" && p.method === "send" ? (p.wallet === "bitcoin" ? 5 : 1) : 0
  let otherAmount: number | undefined
  if (p.method === "convert" || p.method === "card-load") {
    if (!p.other || p.other === p.wallet) throw Error("Choose another wallet.")
    otherAmount =
      p.wallet === "cash"
        ? p.amount * DEMO_SATS_PER_CENT
        : p.other === "cash"
        ? Math.floor(p.amount / DEMO_SATS_PER_CENT)
        : p.amount
    if (!otherAmount) throw Error("Increase the amount for this exchange.")
  } else if (p.other) throw Error("Invalid destination wallet.")
  if (
    p.method === "card-pay" &&
    (!book.cardReady ||
      (book.cardTries ?? 3) < 1 ||
      (book.cardLimit !== undefined && p.amount > book.cardLimit))
  )
    throw Error("Check the sample card status and spending limit.")
  if (p.method === "cashout" && (book.level ?? 3) < 3)
    throw Error("Link a sample bank in Account level first.")
  if (direction === "out" && balances(book)[p.wallet] < p.amount + fee)
    throw Error("Your demo balance is too low.")
  if (p.method === "reward" && book.earned) throw Error("Reward already claimed.")
  return { direction, fee, otherAmount }
}
export function submit(
  book: Book,
  p: Proposal,
  { id, now }: { id: number; now: number },
): Book {
  // An approval belongs to a single draft, including across multiple quick taps.
  if (id !== book.next) return book
  const q = quote(book, p)
  const phase: Phase = p.method === "receive" ? "Waiting" : "Paid"
  return {
    ...book,
    next: id + 1,
    earned: book.earned || p.method === "reward",
    rows: [{ ...p, ...q, id, time: now, phase }, ...book.rows],
  }
}
export function advance(
  book: Book,
  id: number,
  action: "detect" | "settle" | "cancel",
): Book {
  const r = book.rows.find((x) => x.id === id)
  if (!r || r.method !== "receive") return book
  const phase =
    action === "detect" && r.phase === "Waiting"
      ? "Payment detected"
      : action === "settle" && r.phase === "Payment detected"
      ? "Paid"
      : action === "cancel" && r.phase === "Waiting"
      ? "Canceled"
      : undefined
  return phase
    ? { ...book, rows: book.rows.map((x) => (x.id === id ? { ...x, phase } : x)) }
    : book
}
export const receiptTitle = (r: Entry) =>
  ({
    "send": r.rail === "flash" ? "Sent to " + r.peer : "Sent",
    "receive":
      r.rail === "flash"
        ? "Received from " + r.peer
        : "Receive " +
          { usdt: "USDT", lightning: "Lightning", bitcoin: "Bitcoin", flash: "Flash" }[
            r.rail
          ],
    "topup": "Top up",
    "cashout": "Cash out",
    "convert": "Wallet exchange",
    "card-load": "Flashcard top up",
    "card-pay": "Card purchase",
    "reward": "Reward earned",
  }[r.method])

// Only canned choices are accepted in the card simulation. No real PIN is collected.
export function attemptSampleCard(b: Book, correct: boolean): Book {
  const tries = b.cardTries ?? 3
  if (!b.cardReady || !tries) return b
  return { ...b, cardTries: correct ? 3 : Math.max(0, tries - 1) }
}
export function demoRequest(r: Entry) {
  return "FLASH-DEMO/RECEIVE/" + r.id + "/" + r.rail + "/" + r.amount
}
export function reportCsv(b: Book) {
  const cell = (s: string) =>
    '"' + (/^[=+@\-\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"'
  return [
    ["Receipt", "Status", "Direction", "Amount", "Unit", "Fee", "Contact"].join(","),
    ...b.rows.map((r) =>
      [
        r.id,
        r.phase,
        r.direction,
        r.wallet === "cash" ? (r.amount / 100).toFixed(2) : r.amount,
        r.wallet === "cash" ? "USD" : "sat",
        r.wallet === "cash" ? (r.fee / 100).toFixed(2) : r.fee,
        cell(r.peer),
      ].join(","),
    ),
  ].join("\n")
}

// A damaged sample must offer a reset. It must never select the regular wallet.
export function isBook(value: unknown): value is Book {
  if (!value || typeof value !== "object") return false
  const b = value as Book
  if (
    !(
      b.version === 1 &&
      Number.isSafeInteger(b.next) &&
      b.next > 0 &&
      typeof b.name === "string" &&
      ["system", "light", "dark"].includes(b.theme) &&
      ["USD", "JMD"].includes(b.currency) &&
      ["Doctor Bird", "Cashu", "Fedimint"].includes(b.card) &&
      [b.hidden, b.advanced, b.cardReady, b.earned].every(
        (x) => typeof x === "boolean",
      ) &&
      [b.contacts, b.messages, b.feed ?? []].every(
        (a) => Array.isArray(a) && a.every((s) => typeof s === "string"),
      ) &&
      [0, 1, 2, 3].includes(b.level ?? 3) &&
      Array.isArray(b.rows)
    )
  )
    return false
  const seen = new Set<number>()
  return b.rows.every((r) => {
    if (!r || seen.has(r.id) || !Number.isSafeInteger(r.id) || r.id < 1 || r.id >= b.next)
      return false
    seen.add(r.id)
    return (
      ["cash", "bitcoin", "card"].includes(r.wallet) &&
      ["in", "out"].includes(r.direction) &&
      ["flash", "lightning", "bitcoin", "usdt"].includes(r.rail) &&
      ["Waiting", "Payment detected", "Paid", "Canceled"].includes(r.phase) &&
      [
        "send",
        "receive",
        "topup",
        "cashout",
        "convert",
        "card-load",
        "card-pay",
        "reward",
      ].includes(r.method) &&
      typeof r.peer === "string" &&
      Number.isSafeInteger(r.amount) &&
      r.amount > 0 &&
      Number.isSafeInteger(r.fee) &&
      r.fee >= 0 &&
      Number.isFinite(r.time) &&
      (r.other === undefined ||
        (["cash", "bitcoin", "card"].includes(r.other) &&
          Number.isSafeInteger(r.otherAmount) &&
          Number(r.otherAmount) > 0))
    )
  })
}
