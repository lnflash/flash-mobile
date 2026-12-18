import { isInvoice, parseCardOrderMessage } from "../card-order-bridge"

// The data part of the mainnet example in the BOLT11 specification. Only its
// shape matters here: the send flow decodes and checks the invoice in full.
const DATA =
  "pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpuaztrnwngzn3kdzw5hydlzf03qdgm2hdq27cqv3agm2awhz5se903vruatfhq77w3ls4evs3ch9zw97j25emudupq63nyw24cg27h2rspfj9srp"

// The project's jest types have no it.each, so tables run through this.
const eachRow =
  <Row extends unknown[]>(rows: Row[]) =>
  (name: string, fn: (...row: Row) => void | Promise<void>): void => {
    for (const row of rows) {
      it(name.replace("%s", String(row[0])), () => fn(...row))
    }
  }

const MAINNET = "lnbc2500u1" + DATA
const PAGE = "https://getflash.io/cards/"

const pay = (invoice: unknown, url = PAGE) =>
  parseCardOrderMessage(
    url,
    url,
    JSON.stringify({ v: 1, type: "pay", orderId: "ord_1", invoice }),
  )

describe("isInvoice accepts a BOLT11 invoice by its prefix", () => {
  eachRow<[string, string]>([
    ["mainnet (lnbc) with an amount", MAINNET],
    ["mainnet (lnbc) with no amount", "lnbc1" + DATA],
    ["testnet (lntb)", "lntb20m1" + DATA],
    ["signet (lntbs)", "lntbs2500u1" + DATA],
    ["regtest (lnbcrt)", "lnbcrt500n1" + DATA],
    ["all upper case, as in a QR code", MAINNET.toUpperCase()],
  ])("%s", (_label, value) => {
    expect(isInvoice(value)).toBe(true)
  })
})

describe("isInvoice refuses anything else", () => {
  eachRow<[string, string]>([
    [
      "an LNURL",
      "lnurl1dp68gurn8ghj7um9wfmxjcm99e3k7mf0v9cxj0m385ekvcenxc6r2c35xvukxefcv5mkvv34x5ekzd3ev56nyd3hxqurzepexejxxepnxscrvwfnv9nxzcn9xq6xyefhvgcxxcmyxymnserxfq5fns",
    ],
    [
      "an LNURL in upper case",
      "LNURL1DP68GURN8GHJ7UM9WFMXJCM99E3K7MF0V9CXJ0M385EKVCENXC6R2C",
    ],
    ["an LNURL that starts like an invoice", "lnurlbc1" + DATA],
    ["a Lightning address", "someone@getflash.io"],
    [
      "a BOLT12 offer",
      "lno1qcp4256ypqpq86q2pucnq42ngssx2an9wfujqerp0y2pqun4wd68jtn00fkxzcnn9ehhyec" +
        "q".repeat(20),
    ],
    ["an on-chain address", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"],
    [
      "an on-chain address with a scheme",
      "bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq",
    ],
    ["an invoice with a trailing space", MAINNET + " "],
    ["an invoice with a leading space", " " + MAINNET],
    ["an invoice in mixed case", "lnBC2500u1" + DATA],
    ["an invoice with one upper case letter in the data", MAINNET.slice(0, -1) + "P"],
    ["an unknown network", "lnxy2500u1" + DATA],
    ["no separator", "lnbc2500u" + DATA],
    ["a letter outside the bech32 alphabet (b)", "lnbc2500u1b" + DATA],
    ["a letter outside the bech32 alphabet (o)", "lnbc2500u1" + DATA + "o"],
    ["an amount with a leading zero", "lnbc02500u1" + DATA],
    ["an unknown amount unit", "lnbc2500x1" + DATA],
    ["too long", "lnbc1" + "q".repeat(1998)],
  ])("%s", (_label, value) => {
    expect(isInvoice(value)).toBe(false)
  })
})

describe("a pay message reaches the app only with a real-shaped invoice", () => {
  it("passes a real-shaped invoice from the order page", () => {
    expect(pay(MAINNET)).toEqual({ type: "pay", orderId: "ord_1", invoice: MAINNET })
  })

  eachRow<[string, string]>([
    ["another site", "https://example.com/cards/"],
    ["a look-alike host", "https://getflash.io.example.com/cards/"],
    ["plain http", "http://getflash.io/cards/"],
    ["the admin pages", "https://getflash.io/cards/admin/"],
  ])("does nothing for a message from %s", (_label, url) => {
    expect(pay(MAINNET, url)).toBeNull()
  })

  eachRow<[string, string]>([
    ["an LNURL", "lnurl1dp68gurn8ghj7um9wfmxjcm99e3k7mf0v9cxj0m385ekvcenxc6r2c"],
    ["a Lightning address", "someone@getflash.io"],
    ["a BOLT12 offer", "lno1qcp4256ypqpq86q2pucnq42ngssx2an9wfujqerp0y2pq"],
    ["an on-chain address", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"],
    ["a trailing space", MAINNET + " "],
    ["mixed case", "lnBC2500u1" + DATA],
  ])("does nothing for %s", (_label, invoice) => {
    expect(pay(invoice)).toBeNull()
  })
})
