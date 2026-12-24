import { sendZap } from "@app/utils/nostr/zap"

it("answers a payment that rejects as a failure, not an exception", async () => {
  const json = (body: unknown) => ({ ok: true, json: async () => body })
  const fetchMock = jest
    .fn()
    .mockResolvedValueOnce(
      json({
        callback: "https://example.com/cb",
        minSendable: 1000,
        maxSendable: 1e9,
        allowsNostr: false,
        tag: "payRequest",
      }),
    )
    .mockResolvedValueOnce(json({ pr: "lnbc1" }))
  global.fetch = fetchMock as unknown as typeof fetch

  const result = await sendZap({
    lud16: "alice@example.com",
    amountSats: 21,
    recipientPubkey: "ab",
    payInvoice: async () => Promise.reject(new Error("network down")),
  } as unknown as Parameters<typeof sendZap>[0])
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(result).toEqual({ success: false, error: "network down" })
})
