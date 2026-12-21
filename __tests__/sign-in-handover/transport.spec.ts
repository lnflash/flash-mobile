/**
 * publishHandover: nostr-tools resolves (not rejects) with
 * "connection failure: ..." when a relay can't be reached, so an offline
 * phone must not count that as delivered.
 */
const publish = jest.fn()

jest.mock("nostr-tools", () => {
  const actual = jest.requireActual("nostr-tools")
  return {
    ...actual,
    SimplePool: jest
      .fn()
      .mockImplementation(() => ({ publish, subscribeMany: jest.fn() })),
  }
})

import { publishHandover } from "@app/utils/sign-in-handover/transport"

const event = {} as never

describe("publishHandover", () => {
  it("is false when no relay could be reached", async () => {
    publish.mockReturnValue([
      Promise.resolve("connection failure: Error: offline"),
      Promise.resolve("connection failure: Error: offline"),
      Promise.reject(new Error("blocked")),
    ])
    await expect(publishHandover(event)).resolves.toBe(false)
  })

  it("is true once one relay accepted", async () => {
    publish.mockReturnValue([
      Promise.resolve("connection failure: Error: offline"),
      Promise.resolve(""),
    ])
    await expect(publishHandover(event)).resolves.toBe(true)
  })
})
