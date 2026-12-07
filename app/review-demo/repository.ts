import { Book, DEMO_STORE, fresh, isBook } from "./book"
type KV = {
  getItem: (key: string) => Promise<string | null>
  setItem: (key: string, value: string) => Promise<void>
  removeItem: (key: string) => Promise<void>
}
export class DemoRepository {
  private tail: Promise<unknown> = Promise.resolve()
  private value: Book | null = null
  private listeners = new Set<() => void>()
  private readonly storage: KV
  constructor(storage: KV) {
    this.storage = storage
  }
  get = () => this.value
  listen = (f: () => void) => {
    this.listeners.add(f)
    return () => {
      this.listeners.delete(f)
    }
  }
  private set(v: Book | null) {
    this.value = v
    this.listeners.forEach((f) => f())
  }
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.tail.then(fn, fn)
    this.tail = p.catch(() => undefined)
    return p
  }
  load = () =>
    this.run(async () => {
      let s: string | null
      try {
        s = await this.storage.getItem(DEMO_STORE)
      } catch {
        // An unreadable store holds no demo to restore. It must not keep a real
        // user out of their wallet, so the live app opens instead.
        this.set(null)
        return
      }
      if (s === null) {
        this.set(null)
        return
      }
      const b = JSON.parse(s)
      if (!isBook(b)) throw Error("Demo data could not be opened.")
      this.set(b)
    })
  start = () =>
    this.run(async () => {
      const b = fresh(Date.now())
      await this.storage.setItem(DEMO_STORE, JSON.stringify(b))
      this.set(b)
    })
  change = (fn: (b: Book) => Book) =>
    this.run(async () => {
      if (!this.value) throw Error("Open the demo first.")
      const b = fn(this.value)
      if (b !== this.value) {
        await this.storage.setItem(DEMO_STORE, JSON.stringify(b))
        this.set(b)
      }
    })
  leave = () =>
    this.run(async () => {
      await this.storage.removeItem(DEMO_STORE)
      this.set(null)
    })
}
