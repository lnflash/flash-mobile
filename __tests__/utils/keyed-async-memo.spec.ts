import { createKeyedAsyncMemo } from "@app/utils/keyed-async-memo"

describe("createKeyedAsyncMemo", () => {
  let now = 1_000_000

  beforeEach(() => {
    now = 1_000_000
    jest.spyOn(Date, "now").mockImplementation(() => now)
  })
  afterEach(() => jest.restoreAllMocks())

  it("shares a request that is still on its way", async () => {
    const memo = createKeyedAsyncMemo<number>({ keepMs: 100 })
    const ask = jest.fn(async () => 1)
    await expect(Promise.all([memo("a", ask), memo("a", ask)])).resolves.toEqual([1, 1])
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it("asks separately for each key", async () => {
    const memo = createKeyedAsyncMemo<string>({ keepMs: 100 })
    await expect(memo("a", async () => "a")).resolves.toBe("a")
    await expect(memo("b", async () => "b")).resolves.toBe("b")
  })

  it("counts the age from when the request was sent, not answered", async () => {
    const memo = createKeyedAsyncMemo<number>({ keepMs: 100 })
    let answer: (value: number) => void = () => undefined
    const first = memo(
      "a",
      () =>
        new Promise<number>((resolve) => {
          answer = resolve
        }),
    )
    now += 90
    answer(1)
    await first
    now += 10
    await expect(memo("a", async () => 2)).resolves.toBe(2)
  })

  it("stops sharing a request that never answers, however long answers are kept", async () => {
    const memo = createKeyedAsyncMemo<number>({ keepMs: Infinity, pendingMs: 100 })
    const stuck = jest.fn(
      () =>
        new Promise<number>(() => {
          // never answers
        }),
    )
    memo("a", stuck)
    now += 99
    memo("a", stuck)
    expect(stuck).toHaveBeenCalledTimes(1)
    now += 1
    await expect(memo("a", async () => 2)).resolves.toBe(2)
    now += 1_000_000
    await expect(memo("a", stuck)).resolves.toBe(2)
  })

  it("asks again after a clock set back", async () => {
    const memo = createKeyedAsyncMemo<number>({ keepMs: 100 })
    await memo("a", async () => 1)
    now -= 5000
    await expect(memo("a", async () => 2)).resolves.toBe(2)
  })

  it("keeps neither a failure nor an answer it cannot use", async () => {
    const memo = createKeyedAsyncMemo<number | undefined>({
      keepMs: 100,
      isUsable: (value) => value !== undefined,
    })
    await expect(
      memo("a", async () => {
        throw new Error("offline")
      }),
    ).rejects.toThrow("offline")
    await expect(memo("a", async () => undefined)).resolves.toBeUndefined()
    await expect(memo("a", async () => 3)).resolves.toBe(3)
  })

  it("does not drop a newer answer when an older request fails late", async () => {
    const memo = createKeyedAsyncMemo<number>({ keepMs: 100 })
    let fail: (err: Error) => void = () => undefined
    const old = memo(
      "a",
      () =>
        new Promise<number>((_, reject) => {
          fail = reject
        }),
    )
    now += 100
    await memo("a", async () => 2)
    fail(new Error("late"))
    await expect(old).rejects.toThrow("late")
    const ask = jest.fn(async () => 3)
    await expect(memo("a", ask)).resolves.toBe(2)
    expect(ask).not.toHaveBeenCalled()
  })
})
