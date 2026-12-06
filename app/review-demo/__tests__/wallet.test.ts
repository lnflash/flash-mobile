// eslint-disable-next-line import/no-extraneous-dependencies -- typed Jest runner provided by the pinned Jest installation
import { it } from "@jest/globals"
import {
  advance,
  attemptSampleCard,
  balances,
  demoAccess,
  demoPhone,
  demoRequest,
  DEMO_STORE,
  display,
  fresh,
  isBook,
  parseAmount,
  quote,
  receiptTitle,
  reportCsv,
  submit,
  type Proposal,
} from "../book"
import { DemoRepository } from "../repository"
import { enterDemo, onDemoEntry } from "../session"
const now = 1730000000000,
  start = () => fresh(now)
const req: Proposal = {
  method: "receive",
  rail: "usdt",
  wallet: "cash",
  peer: "Sample payer",
  amount: 125,
}
const tx = (x: Partial<Proposal> = {}) => ({ ...req, ...x })
it.each(["+18765550110", "+1 (876) 555-0110", "876-555-0110"])(
  "only the demo pair opens the wallet using %s",
  (n) => {
    expect(demoAccess(n, "000000")).toBe(true)
    expect(demoAccess(n, "123456")).toBe(false)
  },
)
it.each([
  "+1 876 555 0111",
  "",
  "a+18765550110",
  "+1 876 555 0110 ext 9",
  "187655501100",
  "000000",
])("rejects a different phone %s", (n) => expect(demoPhone(n)).toBe(false))
it("does not authenticate or retain an entry event", () => {
  const f = jest.fn()
  const off = onDemoEntry(f)
  enterDemo("code")
  off()
  enterDemo()
  expect(f.mock.calls).toEqual([["code"]])
})
it.each(["0", "-1", ".001", "0x7", "1e5", "Infinity", "1000000000", "1.239"])(
  "rejects invalid amounts %s",
  (s) => expect(parseAmount(s, "cash")).toBe(0),
)
it("preserves smallest units", () => {
  expect(parseAmount(".01", "cash")).toBe(1)
  expect(parseAmount("1.25", "cash")).toBe(125)
  expect(parseAmount("1.25", "card")).toBe(0)
  expect(display(125, "cash")).toBe("$1.25")
})
it.each(["usdt", "lightning", "bitcoin"] as const)(
  "shows a nonpayable %s request and only credits once",
  (rail) => {
    const b = start(),
      r = submit(b, tx({ rail }), { id: 3, now })
    expect(demoRequest(r.rows[0])).toBe("FLASH-DEMO/RECEIVE/3/" + rail + "/125")
    expect(advance(r, 3, "settle")).toBe(r)
    expect(balances(r)).toEqual(balances(b))
    const d = advance(r, 3, "detect")
    expect(d.rows[0].phase).toBe("Payment detected")
    expect(advance(d, 3, "detect")).toBe(d)
    expect(balances(d)).toEqual(balances(b))
    const s = advance(d, 3, "settle")
    expect(advance(s, 3, "settle")).toBe(s)
    expect(submit(s, req, { id: 3, now })).toBe(s)
    expect(s.rows).toHaveLength(3)
    expect(balances(s).cash).toBe(6250)
    expect(isBook(s)).toBe(true)
  },
)
it("can cancel an unpaid request, and never undoes a detected or paid receipt", () => {
  const b = submit(start(), req, { id: 3, now })
  const c = advance(b, 3, "cancel")
  expect(advance(c, 3, "detect")).toBe(c)
  expect(balances(c).cash).toBe(6125)
  const d = advance(b, 3, "detect")
  expect(advance(d, 3, "cancel")).toBe(d)
})
it("exercises withdrawals, deposits, Flash, Bitcoin, Lightning, and card and exchange bookkeeping", () => {
  let b = start()
  for (const p of [
    tx({ method: "topup", amount: 1000 }),
    tx({ method: "cashout", amount: 400 }),
    tx({ method: "send", rail: "flash", peer: "@maya", amount: 125 }),
    tx({ method: "send", rail: "lightning", amount: 200 }),
    tx({ method: "send", rail: "bitcoin", wallet: "bitcoin", amount: 200 }),
    tx({ method: "convert", wallet: "cash", other: "bitcoin", amount: 50 }),
    tx({ method: "card-load", wallet: "cash", other: "card", amount: 25 }),
    tx({ method: "card-pay", wallet: "card", amount: 10 }),
  ]) {
    b = submit(b, p, { id: b.next, now })
  }
  expect(balances(b)).toEqual({ cash: 6325, bitcoin: 25295, card: 2740 })
  expect(
    receiptTitle(b.rows.find((r) => r.peer === "@maya" && r.direction === "out")!),
  ).toBe("Sent to @maya")
  expect(() => quote(b, tx({ method: "send", amount: 999999 }))).toThrow()
  expect(() => quote({ ...b, level: 0 }, tx({ method: "cashout" }))).toThrow()
  expect(() =>
    quote({ ...b, cardReady: false }, tx({ method: "card-pay", wallet: "card" })),
  ).toThrow()
})
it("requires a working sample card and respects limits", () => {
  let b = start()
  for (let i = 0; i < 3; i += 1) b = attemptSampleCard(b, false)
  expect(b.cardTries).toBe(0)
  expect(attemptSampleCard(b, true)).toBe(b)
  expect(() => quote(b, tx({ method: "card-pay", wallet: "card" }))).toThrow()
  expect(() =>
    quote(
      { ...b, cardTries: 3, cardLimit: 100 },
      tx({ method: "card-pay", wallet: "card", amount: 101 }),
    ),
  ).toThrow()
})
it("keeps a single rewards credit and exports an inert report", () => {
  const b = submit(start(), tx({ method: "reward", wallet: "bitcoin", amount: 100 }), {
    id: 3,
    now,
  })
  expect(() =>
    submit(b, tx({ method: "reward", wallet: "bitcoin" }), { id: 4, now }),
  ).toThrow()
  expect(reportCsv(b)).toContain('"\'@maya"')
})
function store() {
  const m = new Map([["customer.example", "untouched"]])
  return {
    m,
    getItem: async (k: string) => m.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      m.set(k, v)
    },
    removeItem: async (k: string) => {
      m.delete(k)
    },
  }
}
it("serializes rapid taps, reopens Paid and can reset or exit only the demo", async () => {
  const kv = store(),
    r = new DemoRepository(kv)
  await r.load()
  expect(r.get()).toBeNull()
  await r.start()
  await Promise.all([1, 2].map(() => r.change((b) => submit(b, req, { id: 3, now }))))
  await r.change((b) => advance(b, 3, "detect"))
  await Promise.all([1, 2].map(() => r.change((b) => advance(b, 3, "settle"))))
  const again = new DemoRepository(kv)
  await again.load()
  expect(again.get()?.rows).toHaveLength(3)
  expect(balances(again.get()!).cash).toBe(6250)
  await again.start()
  expect(again.get()?.rows).toHaveLength(2)
  await again.leave()
  expect(Array.from(kv.m.entries())).toEqual([["customer.example", "untouched"]])
  await expect(again.change((b) => b)).rejects.toThrow()
})
it.each([
  {},
  { ...fresh(now), rows: [null] },
  { ...fresh(now), next: 1 },
  { ...fresh(now), contacts: [{}] },
])("stops on malformed persisted sample data", async (v) => {
  const kv = store()
  kv.m.set(DEMO_STORE, JSON.stringify(v))
  const r = new DemoRepository(kv)
  await expect(r.load()).rejects.toThrow()
  expect(kv.m.get("customer.example")).toBe("untouched")
})
it("does not display a successful mutation after storage failure", async () => {
  const kv = store(),
    r = new DemoRepository(kv)
  await r.start()
  kv.setItem = async () => {
    throw Error("disk full")
  }
  await expect(r.change((b) => submit(b, req, { id: 3, now }))).rejects.toThrow()
  expect(r.get()?.next).toBe(3)
})
