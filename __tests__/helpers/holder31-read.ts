import { createFakeCard } from "./fake-cashu"

// Public GET_INFO (P1=4) and GET_CARD (P1=0) bodies captured from Setup 17's
// real CashuApplet on jCardSim, after a new SELECT with no grant or PIN.
const captures = {
  blank: {
    info: "030180000080FF000403000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000F7030000",
    record:
      "04000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
  },
  factory: {
    info: "030180000080FF000403000100000000000000000000000000000000000000000000000000000000000000010000000000000000000000F7030000",
    record:
      "040100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000012D000000",
  },
  owned: {
    info: "030180000080FF010403000100000000010000000000000000000000000000000000000000000000000000010000000000000000000000F7030000",
    record:
      "0401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001168747470733A2F2F6D696E742E74657374464C32",
  },
}

const bytes = (hex: string) => Array.from(Buffer.from(hex, "hex"))

export function holder31ReadFixture(state: keyof typeof captures = "owned") {
  const info = bytes(captures[state].info)
  const record = bytes(captures[state].record)
  const signer = createFakeCard(128)
  // The simulator's volatile AUTH answer cannot be replayed. Answer each
  // fresh challenge using the existing test card's key and real BIP-340.
  const balance: number[] = []
  const sent: number[][] = []
  const transceive = async (apdu: number[]) => {
    sent.push(apdu)
    const [cla, ins, p1] = apdu
    if (cla === 0 && ins === 0xa4) return [3, 1, 0x90, 0]
    if (ins === 0x10 || ins === 0x15) return signer.transceive(apdu)
    if (ins === 0x01 && p1 === 4) return [...info, 0x90, 0]
    if (ins === 0x16 && p1 === 0) return [...record, 0x90, 0]
    if (ins === 0x11 && p1 === 1) return [...balance, 0x90, 0]
    throw new Error("Unexpected protocol 3.1 command")
  }
  return { info, record, balance, sent, transceive, pubkey: signer.pubkey }
}
