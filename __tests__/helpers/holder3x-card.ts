/**
 * A scripted protocol 3.1 or 3.2 card for top-up tests (spec/APDU.md at 3.2).
 *
 * It answers SELECT with the chosen minor, GET_INFO P1=4 from Setup 17's
 * captured 3.1 bodies (bytes 0-1 set to the minor), GROUP_KEYS for the date 0
 * with t, P + t·G and 33 zeros, GET_CARD P1=2 with the given keyset table,
 * KEYSET_KEYS and LOAD_PROOF as a card that takes them, and everything else
 * (GET_PUBKEY, AUTH, GET_CARD P1=0, GET_BALANCE) as `holder31ReadFixture`.
 * `respond` is asked first, so a test can script any answer (a 6982, a lost
 * tap) for any command. Nothing here checks a PIN.
 */
import { tweakedKey } from "@app/utils/cashu-card"

import { holder31ReadFixture } from "./holder31-read"

const OK = [0x90, 0x00]

/** The fake card's t for the date 0: a scalar well under the curve order. */
export const HOLDER3X_TWEAK = "1f".repeat(32)

const bytes = (hex: string) => Array.from(Buffer.from(hex, "hex"))

export type Holder3xCardOptions = {
  /** SELECT and GET_INFO's minor: 1 or 2 (or another, to test a refusal). */
  minor?: number
  state?: Parameters<typeof holder31ReadFixture>[0]
  tweak?: string
  /** Change the 98-byte GROUP_KEYS answer before it is sent. */
  groupKeys?: (good: number[]) => number[]
  /** Change the 59-byte GET_INFO P1=4 body in place. */
  info?: (body: number[]) => void
  /** GET_CARD P1=2's body: the count, then 8 bytes and a state byte each. */
  table?: number[]
  /** KEYSET_KEYS P1=2's answer, hex: by default the begin's 8 bytes. */
  taughtId?: string
  /** Asked first; an answer here is sent as it is. */
  respond?: (apdu: number[]) => number[] | undefined | Promise<number[] | undefined>
}

export function holder3xCard(options: Holder3xCardOptions = {}) {
  const { minor = 2, state = "owned", tweak = HOLDER3X_TWEAK } = options
  const base = holder31ReadFixture(state)
  const loadKey = tweakedKey(base.pubkey, tweak)
  const sent: number[][] = []
  /** Every LOAD_PROOF APDU the card took. */
  const loaded: number[][] = []
  /** Every KEYSET_KEYS APDU the card took. */
  const taught: number[][] = []
  let teaching: number[] = []

  const transceive = async (apdu: number[]): Promise<number[]> => {
    sent.push(apdu)
    const scripted = await options.respond?.(apdu)
    if (scripted) return scripted
    const [cla, ins, p1] = apdu
    if (cla === 0 && ins === 0xa4) return [3, minor, ...OK]
    if (ins === 0x01 && p1 === 4) {
      const body = (await base.transceive(apdu)).slice(0, -2)
      body[1] = minor
      options.info?.(body)
      return [...body, ...OK]
    }
    if (ins === 0x1d) {
      const good = [...bytes(tweak), ...bytes(loadKey), ...Array(33).fill(0)]
      return [...(options.groupKeys?.(good) ?? good), ...OK]
    }
    if (ins === 0x16 && p1 === 2) return [...(options.table ?? [0]), ...OK]
    if (ins === 0x38) {
      taught.push(apdu)
      if (p1 === 0) teaching = apdu.slice(5, 13)
      if (p1 === 2)
        return [...(options.taughtId ? bytes(options.taughtId) : teaching), ...OK]
      return OK
    }
    if (ins === 0x30) {
      loaded.push(apdu)
      return [loaded.length - 1, ...(p1 === 1 ? [1] : []), ...OK]
    }
    return base.transceive(apdu)
  }

  return { transceive, sent, loaded, taught, pubkey: base.pubkey, loadKey, tweak }
}
