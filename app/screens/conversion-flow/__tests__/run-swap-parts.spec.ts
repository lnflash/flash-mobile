import { runSwapParts, RunSwapPartsArgs, SwapRunProgress } from "../run-swap-parts"

type Prepare = RunSwapPartsArgs["preparePart"]
type Pay = RunSwapPartsArgs["payPart"]
type Wait = RunSwapPartsArgs["waitForArrival"]

// Each prepared part gets its own invoice and a one-cent fee.
const preparing = (): jest.MockedFunction<Prepare> => {
  let n = 0
  return jest.fn(async ({ cents }) => {
    n += 1
    return { data: { lnInvoice: `lnbc-part-${n}`, cents, feeCents: 1 }, err: null }
  })
}

const paying = (...outcomes: Awaited<ReturnType<Pay>>[]): jest.MockedFunction<Pay> => {
  const pay = jest.fn<ReturnType<Pay>, Parameters<Pay>>()
  outcomes.forEach((outcome) => pay.mockResolvedValueOnce(outcome))
  pay.mockResolvedValue({ outcome: "sent" })
  return pay
}

const arriving = (
  ...outcomes: Awaited<ReturnType<Wait>>[]
): jest.MockedFunction<Wait> => {
  const wait = jest.fn<ReturnType<Wait>, Parameters<Wait>>()
  outcomes.forEach((outcome) => wait.mockResolvedValueOnce(outcome))
  wait.mockResolvedValue("arrived")
  return wait
}

const FIVE = [9_500, 9_500, 9_500, 9_500, 9_500]

describe("runSwapParts", () => {
  it("converts every part in order, each on its own invoice, and reports no stop", async () => {
    const preparePart = preparing()
    const payPart = paying()
    const waitForArrival = arriving()

    const result = await runSwapParts({
      parts: FIVE,
      preparePart,
      payPart,
      waitForArrival,
    })

    expect(result).toEqual({
      totalCents: 47_500,
      partCount: 5,
      completedParts: 5,
      convertedCents: 47_500,
      stoppedPartCents: null,
      stop: null,
    })
    expect(payPart.mock.calls.map(([invoice]) => invoice)).toEqual([
      "lnbc-part-1",
      "lnbc-part-2",
      "lnbc-part-3",
      "lnbc-part-4",
      "lnbc-part-5",
    ])
  })

  it("starts a part only after the one before it has arrived", async () => {
    const order: string[] = []
    const preparePart: Prepare = async ({ cents }) => {
      order.push("prepare")
      return { data: { lnInvoice: "lnbc", cents, feeCents: 0 }, err: null }
    }
    const payPart: Pay = async () => {
      order.push("pay")
      return { outcome: "sent" }
    }
    const waitForArrival: Wait = async () => {
      order.push("arrived")
      return "arrived"
    }

    await runSwapParts({ parts: [100, 100], preparePart, payPart, waitForArrival })

    expect(order).toEqual(["prepare", "pay", "arrived", "prepare", "pay", "arrived"])
  })

  it("pays the review screen's invoice for a one-part swap and prepares nothing", async () => {
    const preparePart = preparing()
    const payPart = paying()

    const result = await runSwapParts({
      parts: [2_800],
      prepared: { lnInvoice: "lnbc-reviewed", cents: 2_800, feeCents: 0 },
      preparePart,
      payPart,
      waitForArrival: arriving(),
    })

    expect(preparePart).not.toHaveBeenCalled()
    expect(payPart).toHaveBeenCalledWith("lnbc-reviewed")
    expect(result.stop).toBeNull()
    expect(result.convertedCents).toBe(2_800)
  })

  it("prepares every part afresh when the swap is split, ignoring the whole-amount invoice", async () => {
    const preparePart = preparing()
    const payPart = paying()

    await runSwapParts({
      parts: [100, 100],
      prepared: { lnInvoice: "lnbc-whole-amount", cents: 200, feeCents: 0 },
      preparePart,
      payPart,
      waitForArrival: arriving(),
    })

    expect(preparePart).toHaveBeenCalledTimes(2)
    expect(payPart).not.toHaveBeenCalledWith("lnbc-whole-amount")
  })

  it("does not wait for a part the server already reports paid", async () => {
    const waitForArrival = arriving()

    const result = await runSwapParts({
      parts: [100],
      preparePart: preparing(),
      payPart: paying({ outcome: "settled" }),
      waitForArrival,
    })

    expect(waitForArrival).not.toHaveBeenCalled()
    expect(result.completedParts).toBe(1)
  })

  it("stops on a refused payment, keeps what converted, and pays nothing further", async () => {
    const payPart = paying(
      { outcome: "sent" },
      { outcome: "sent" },
      { outcome: "rejected", message: "Insufficient balance" },
    )

    const result = await runSwapParts({
      parts: FIVE,
      preparePart: preparing(),
      payPart,
      waitForArrival: arriving(),
    })

    expect(result).toMatchObject({
      completedParts: 2,
      convertedCents: 19_000,
      stoppedPartCents: 9_500,
      stop: { kind: "failed", message: "Insufficient balance" },
    })
    expect(payPart).toHaveBeenCalledTimes(3)
  })

  it("reports a first part that fails as nothing converted", async () => {
    const result = await runSwapParts({
      parts: FIVE,
      preparePart: preparing(),
      payPart: paying({ outcome: "rejected", message: "no" }),
      waitForArrival: arriving(),
    })

    expect(result).toMatchObject({
      completedParts: 0,
      convertedCents: 0,
      stop: { kind: "failed", message: "no" },
    })
  })

  it("stops as unconfirmed, never failed, when a sent part is not seen to arrive", async () => {
    const payPart = paying()

    const result = await runSwapParts({
      parts: FIVE,
      preparePart: preparing(),
      payPart,
      waitForArrival: arriving("arrived", "timeout"),
    })

    expect(result).toMatchObject({
      completedParts: 1,
      convertedCents: 9_500,
      stoppedPartCents: 9_500,
      stop: { kind: "unconfirmed" },
    })
    // The third part must not go out behind one whose fate is unknown.
    expect(payPart).toHaveBeenCalledTimes(2)
  })

  it("stops as unconfirmed when the payment request itself was lost", async () => {
    const waitForArrival = arriving()

    const result = await runSwapParts({
      parts: [100, 100],
      preparePart: preparing(),
      payPart: paying({ outcome: "unknown" }),
      waitForArrival,
    })

    expect(result.stop).toEqual({ kind: "unconfirmed" })
    expect(result.stoppedPartCents).toBe(100)
    expect(waitForArrival).not.toHaveBeenCalled()
  })

  it("stops as failed, with nothing paid for that part, when preparing it is refused or throws", async () => {
    const refused = jest
      .fn<ReturnType<Prepare>, Parameters<Prepare>>()
      .mockResolvedValue({ data: null, err: "Fee not found." })
    const payPart = paying()

    const result = await runSwapParts({
      parts: [100, 100],
      preparePart: refused,
      payPart,
      waitForArrival: arriving(),
    })
    expect(result.stop).toEqual({ kind: "failed", message: "Fee not found." })
    expect(payPart).not.toHaveBeenCalled()

    const thrown = await runSwapParts({
      parts: [100, 100],
      preparePart: jest.fn().mockRejectedValue(new Error("Network request failed")),
      payPart,
      waitForArrival: arriving(),
    })
    expect(thrown.stop).toEqual({ kind: "failed", message: "Network request failed" })
    expect(payPart).not.toHaveBeenCalled()
  })

  it("tells each part what is left in the Cash wallet after the parts and fees before it", async () => {
    const preparePart = preparing()

    await runSwapParts({
      parts: [100, 100, 100],
      startingBalanceCents: 302,
      preparePart,
      payPart: paying(),
      waitForArrival: arriving(),
    })

    expect(preparePart.mock.calls.map(([args]) => args.availableCents)).toEqual([
      302, 201, 100,
    ])
  })

  it("passes no balance when the balance has not loaded", async () => {
    const preparePart = preparing()

    await runSwapParts({
      parts: [100, 100],
      startingBalanceCents: NaN,
      preparePart,
      payPart: paying(),
      waitForArrival: arriving(),
    })

    expect(preparePart.mock.calls[0][0].availableCents).toBeUndefined()
  })

  it("counts the amount the part was actually prepared for when it was shrunk to fit", async () => {
    const preparePart = jest
      .fn<ReturnType<Prepare>, Parameters<Prepare>>()
      .mockResolvedValueOnce({
        data: { lnInvoice: "a", cents: 100, feeCents: 1 },
        err: null,
      })
      .mockResolvedValueOnce({
        data: { lnInvoice: "b", cents: 97, feeCents: 1 },
        err: null,
      })

    const result = await runSwapParts({
      parts: [100, 100],
      preparePart,
      payPart: paying(),
      waitForArrival: arriving(),
    })

    expect(result.convertedCents).toBe(197)
    expect(result.stop).toBeNull()
  })

  it("does not start the next part once the screen is gone", async () => {
    let gone = false
    const payPart = paying()
    const waitForArrival: Wait = async () => {
      gone = true
      return "arrived"
    }

    const result = await runSwapParts({
      parts: FIVE,
      preparePart: preparing(),
      payPart,
      waitForArrival,
      isCancelled: () => gone,
    })

    expect(payPart).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      completedParts: 1,
      convertedCents: 9_500,
      stop: { kind: "cancelled" },
    })
  })

  it("reports the part, the phase and the running total as it goes", async () => {
    const seen: SwapRunProgress[] = []

    await runSwapParts({
      parts: [100, 100],
      preparePart: preparing(),
      payPart: paying(),
      waitForArrival: arriving(),
      onProgress: (progress) => seen.push(progress),
    })

    expect(seen.map((p) => `${p.partIndex}:${p.phase}:${p.convertedCents}`)).toEqual([
      "0:preparing:0",
      "0:paying:0",
      "0:waiting:0",
      "1:preparing:100",
      "1:paying:100",
      "1:waiting:100",
    ])
  })
})
