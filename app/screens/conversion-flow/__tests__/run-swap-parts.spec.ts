import {
  maxPartFeeCents,
  runSwapParts,
  RunSwapPartsArgs,
  SendVerdict,
  SWAP_VERDICT_TIMEOUT_MS,
  SwapRunProgress,
} from "../run-swap-parts"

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

  it("watches for a payment whose answer was lost, and carries on when it arrives", async () => {
    const waitForArrival = arriving()
    const payPart = paying({ outcome: "unknown" })

    const result = await runSwapParts({
      parts: [100, 100],
      preparePart: preparing(),
      payPart,
      waitForArrival,
    })

    expect(waitForArrival).toHaveBeenCalledWith("lnbc-part-1")
    expect(result.stop).toBeNull()
    expect(result.convertedCents).toBe(200)
  })

  it("stops as unconfirmed when a payment whose answer was lost is not seen to arrive", async () => {
    const payPart = paying({ outcome: "unknown" })

    const result = await runSwapParts({
      parts: [100, 100],
      preparePart: preparing(),
      payPart,
      waitForArrival: arriving("timeout"),
    })

    expect(result.stop).toEqual({ kind: "unconfirmed" })
    expect(result.stoppedPartCents).toBe(100)
    expect(payPart).toHaveBeenCalledTimes(1)
  })

  it("treats a pay call that throws as unknown, not as a failure", async () => {
    const payPart = jest
      .fn<ReturnType<Pay>, Parameters<Pay>>()
      .mockRejectedValue(new Error("boom"))

    const result = await runSwapParts({
      parts: [100],
      preparePart: preparing(),
      payPart,
      waitForArrival: arriving("timeout"),
    })

    expect(result.stop).toEqual({ kind: "unconfirmed" })
  })

  it("does not pay a part when the screen went away while it was being prepared, the first part included", async () => {
    let gone = false
    const preparePart: Prepare = async ({ cents }) => {
      gone = true
      return { data: { lnInvoice: "lnbc", cents, feeCents: 0 }, err: null }
    }
    const payPart = paying()

    const result = await runSwapParts({
      parts: [100, 100],
      preparePart,
      payPart,
      waitForArrival: arriving(),
      isCancelled: () => gone,
    })

    expect(payPart).not.toHaveBeenCalled()
    expect(result.stop).toEqual({ kind: "cancelled" })
  })

  it("stops a split swap before paying a part whose fee is over 1% of it", async () => {
    const preparePart = jest
      .fn<ReturnType<Prepare>, Parameters<Prepare>>()
      .mockResolvedValueOnce({
        data: { lnInvoice: "a", cents: 9_500, feeCents: 95 },
        err: null,
      })
      .mockResolvedValueOnce({
        data: { lnInvoice: "b", cents: 9_500, feeCents: 96 },
        err: null,
      })
    const payPart = paying()

    const result = await runSwapParts({
      parts: [9_500, 9_500],
      preparePart,
      payPart,
      waitForArrival: arriving(),
    })

    expect(payPart).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      completedParts: 1,
      convertedCents: 9_500,
      stoppedPartCents: 9_500,
      stop: { kind: "fee-too-high" },
    })
  })

  it("allows a small part's fee up to five cents, and leaves a one-part swap's reviewed fee alone", async () => {
    expect(maxPartFeeCents(100)).toBe(5)
    expect(maxPartFeeCents(9_500)).toBe(95)
    expect(maxPartFeeCents(10_001)).toBe(101)

    const result = await runSwapParts({
      parts: [100],
      prepared: { lnInvoice: "lnbc-reviewed", cents: 100, feeCents: 50 },
      preparePart: preparing(),
      payPart: paying(),
      waitForArrival: arriving(),
    })
    expect(result.stop).toBeNull()
  })

  describe("when a step never answers", () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    const never = <T>() =>
      new Promise<T>(() => {
        // Never settles.
      })

    it("gives up on a part that cannot be prepared, with nothing paid", async () => {
      const payPart = paying()
      const run = runSwapParts({
        parts: [100, 100],
        preparePart: () => never(),
        payPart,
        waitForArrival: arriving(),
        prepareTimeoutMs: 45_000,
      })

      await jest.advanceTimersByTimeAsync(45_000)

      await expect(run).resolves.toMatchObject({
        stop: { kind: "failed", message: null },
        completedParts: 0,
      })
      expect(payPart).not.toHaveBeenCalled()
    })

    it("treats an unanswered payment as unknown and watches the wallet for it", async () => {
      const waitForArrival = arriving("timeout")
      const run = runSwapParts({
        parts: [100, 100],
        preparePart: preparing(),
        payPart: () => never(),
        waitForArrival,
        payTimeoutMs: 60_000,
      })

      await jest.advanceTimersByTimeAsync(60_000)

      await expect(run).resolves.toMatchObject({ stop: { kind: "unconfirmed" } })
      expect(waitForArrival).toHaveBeenCalledWith("lnbc-part-1")
    })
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

describe("runSwapParts: the server's verdict on a sent part", () => {
  type Read = NonNullable<RunSwapPartsArgs["readSendVerdict"]>

  const reading = (...verdicts: SendVerdict[]): jest.MockedFunction<Read> => {
    const read = jest.fn<ReturnType<Read>, Parameters<Read>>()
    verdicts.forEach((verdict) => read.mockResolvedValueOnce(verdict))
    read.mockResolvedValue("pending")
    return read
  }

  // A wait the test ends by hand, like a payment that has not shown up yet.
  const pendingArrival = () => {
    let end: (outcome: Awaited<ReturnType<Wait>>) => void = () => undefined
    const waitForArrival: Wait = () =>
      new Promise((resolve) => {
        end = resolve
      })
    return { waitForArrival, end: (outcome: Awaited<ReturnType<Wait>>) => end(outcome) }
  }

  const run = (over: Partial<RunSwapPartsArgs>) =>
    runSwapParts({
      parts: [100],
      prepared: { lnInvoice: "lnbc-one", cents: 100, feeCents: 1 },
      preparePart: preparing(),
      payPart: paying(),
      waitForArrival: arriving(),
      verdictPollMs: 5_000,
      ...over,
    })

  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  it("does not ask the server when the payment arrives first", async () => {
    const readSendVerdict = reading()
    const result = await run({ readSendVerdict })
    expect(result.stop).toBeNull()
    expect(readSendVerdict).not.toHaveBeenCalled()
    expect(jest.getTimerCount()).toBe(0)
  })

  it("stops as not delivered as soon as the server says the payment failed", async () => {
    const { waitForArrival } = pendingArrival()
    const readSendVerdict = reading("pending", "failed")
    const running = run({ waitForArrival, readSendVerdict })

    await jest.advanceTimersByTimeAsync(5_000)
    expect(readSendVerdict).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(5_000)

    const result = await running
    expect(result.stop).toEqual({ kind: "not-delivered" })
    expect(result.stoppedPartCents).toBe(100)
    expect(result.convertedCents).toBe(0)
    expect(readSendVerdict).toHaveBeenCalledWith("lnbc-one")
    expect(jest.getTimerCount()).toBe(0)
  })

  it("waits for the wallet, and stops asking, after the server says it settled", async () => {
    const { waitForArrival, end } = pendingArrival()
    const readSendVerdict = reading("success")
    const running = run({ waitForArrival, readSendVerdict })

    await jest.advanceTimersByTimeAsync(20_000)
    expect(readSendVerdict).toHaveBeenCalledTimes(1)
    end("arrived")

    const result = await running
    expect(result.stop).toBeNull()
    expect(result.convertedCents).toBe(100)
  })

  it("is unconfirmed when the server says settled but the wallet never shows it", async () => {
    const { waitForArrival, end } = pendingArrival()
    const readSendVerdict = reading("success")
    const running = run({ waitForArrival, readSendVerdict })

    await jest.advanceTimersByTimeAsync(5_000)
    end("timeout")

    const result = await running
    expect(result.stop).toEqual({ kind: "unconfirmed" })
    expect(result.convertedCents).toBe(0)
    expect(readSendVerdict).toHaveBeenCalledTimes(1)
  })

  it("ends the wallet watch when the server's answer ends the wait", async () => {
    let seen: AbortSignal | undefined
    const waitForArrival: Wait = (_invoice, signal) => {
      seen = signal
      return new Promise(() => {
        // never arrives
      })
    }
    const running = run({ waitForArrival, readSendVerdict: reading("failed") })
    await jest.advanceTimersByTimeAsync(1_000)
    expect(seen?.aborted).toBe(false)
    await jest.advanceTimersByTimeAsync(4_000)
    await running
    expect(seen?.aborted).toBe(true)
  })

  it("keeps waiting through pending, unknown and failing reads", async () => {
    const { waitForArrival, end } = pendingArrival()
    const readSendVerdict = reading("pending", "unknown")
    readSendVerdict.mockRejectedValueOnce(new Error("offline"))
    const running = run({ waitForArrival, readSendVerdict })

    await jest.advanceTimersByTimeAsync(15_000)
    expect(readSendVerdict).toHaveBeenCalledTimes(3)
    end("arrived")

    expect((await running).stop).toBeNull()
    expect(jest.getTimerCount()).toBe(0)
  })

  const lastAnswers: [SendVerdict, unknown][] = [
    ["failed", { kind: "not-delivered" }],
    ["success", { kind: "unconfirmed" }],
    ["pending", { kind: "unconfirmed" }],
    ["unknown", { kind: "unconfirmed" }],
  ]
  lastAnswers.forEach(([lastVerdict, expectedStop]) => {
    it(`asks one last time when the wait runs out: ${lastVerdict}`, async () => {
      const readSendVerdict = reading(lastVerdict)
      const result = await run({
        waitForArrival: arriving("timeout"),
        readSendVerdict,
      })
      expect(readSendVerdict).toHaveBeenCalledTimes(1)
      expect(result.stop).toEqual(expectedStop)
    })
  })

  it("is unconfirmed when the last read throws or never answers", async () => {
    const throwing: Read = () => {
      throw new Error("no client")
    }
    const thrown = await run({
      waitForArrival: arriving("timeout"),
      readSendVerdict: throwing,
    })
    expect(thrown.stop).toEqual({ kind: "unconfirmed" })

    const silent: Read = () =>
      new Promise<SendVerdict>(() => {
        // never answers
      })
    const running = run({ waitForArrival: arriving("timeout"), readSendVerdict: silent })
    await jest.advanceTimersByTimeAsync(SWAP_VERDICT_TIMEOUT_MS)
    expect((await running).stop).toEqual({ kind: "unconfirmed" })
  })

  it("does not pay the next part after one was not delivered", async () => {
    const payPart = paying()
    const result = await run({
      parts: [100, 100, 100],
      prepared: undefined,
      payPart,
      waitForArrival: arriving("arrived", "timeout"),
      readSendVerdict: reading("failed"),
    })
    expect(result.stop).toEqual({ kind: "not-delivered" })
    expect(result.completedParts).toBe(1)
    expect(payPart).toHaveBeenCalledTimes(2)
  })
})
