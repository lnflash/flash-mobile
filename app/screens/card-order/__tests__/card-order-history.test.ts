import AsyncStorage from "@react-native-async-storage/async-storage"

import {
  MAX_SAVED_ORDERS,
  SAVED_ORDERS_KEY,
  forgetOrders,
  readSavedOrders,
  saveOrder,
} from "../card-order-history"

beforeEach(async () => {
  await AsyncStorage.clear()
})

describe("saved card orders (on this phone only)", () => {
  it("saves an order once, newest first, keeping its first time", async () => {
    await saveOrder("ord_a", new Date("2026-12-01T00:00:00Z"))
    await saveOrder("ord_b", new Date("2026-12-02T00:00:00Z"))
    await saveOrder("ord_a", new Date("2026-12-03T00:00:00Z"))
    expect(await readSavedOrders()).toEqual([
      { id: "ord_b", savedAt: "2026-12-02T00:00:00.000Z" },
      { id: "ord_a", savedAt: "2026-12-01T00:00:00.000Z" },
    ])
  })

  it("keeps only the newest orders", async () => {
    for (let i = 0; i < MAX_SAVED_ORDERS + 3; i += 1) await saveOrder(`ord_${i}`)
    const list = await readSavedOrders()
    expect(list).toHaveLength(MAX_SAVED_ORDERS)
    expect(list[0].id).toBe(`ord_${MAX_SAVED_ORDERS + 2}`)
  })

  it("never saves what is not an order id", async () => {
    await saveOrder("../admin")
    await saveOrder("")
    expect(await readSavedOrders()).toEqual([])
  })

  it("drops unreadable or tampered entries instead of throwing", async () => {
    await AsyncStorage.setItem(SAVED_ORDERS_KEY, "{not json")
    expect(await readSavedOrders()).toEqual([])
    await AsyncStorage.setItem(
      SAVED_ORDERS_KEY,
      JSON.stringify([
        { id: "ord_ok", savedAt: "2026-12-01T00:00:00Z" },
        { id: "bad id/", savedAt: "2026-12-01T00:00:00Z" },
        { id: "ord_nodate" },
        "ord_str",
        { id: "ord_ok", savedAt: "2026-12-02T00:00:00Z" },
      ]),
    )
    expect(await readSavedOrders()).toEqual([
      { id: "ord_ok", savedAt: "2026-12-01T00:00:00Z" },
    ])
  })

  it("forgets the orders it is told to", async () => {
    await saveOrder("ord_a")
    await saveOrder("ord_b")
    expect((await forgetOrders(["ord_a"])).map((o) => o.id)).toEqual(["ord_b"])
    expect((await readSavedOrders()).map((o) => o.id)).toEqual(["ord_b"])
  })
})
