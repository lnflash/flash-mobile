import {
  buildSelectApdu,
  CardProtocolError,
  parseResponse,
  statusWordOf,
  Transceiver,
} from "./cashu-card"

// The private POS reader identifies the cardholder applet by this exact AID
// and its two-byte 4.x version. Artwork needs neither a payment key nor a balance.
const FEDIMINT_APPLET_AID = [0xf0, 0x46, 0x4d, 0x43, 0x41, 0x52, 0x44, 0x01]

export type FedimintCard = { version: string }

export const readFedimintFamily = async (
  transceive: Transceiver,
): Promise<FedimintCard | undefined> => {
  let command = buildSelectApdu(FEDIMINT_APPLET_AID)
  const version: number[] = []
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const reply = await transceive(command)
    const status = statusWordOf(reply)
    if (status === 0x6a82 && command[1] === 0xa4) return undefined
    // ISO 7816 can require the actual response length, or return the body
    // through GET RESPONSE. These are the only follow-ups to the SELECT.
    const [sw1, sw2] = reply.slice(-2)
    if (sw1 === 0x6c && reply.length >= 2) {
      command = [...command.slice(0, -1), sw2]
    } else if (sw1 === 0x61 && reply.length >= 2) {
      version.push(...reply.slice(0, -2))
      command = [0x00, 0xc0, 0x00, 0x00, sw2]
    } else {
      version.push(...parseResponse(reply, "Fedimint SELECT"))
      if (version.length !== 2 || version[0] !== 4)
        throw new CardProtocolError("Unsupported Fedimint card version")
      return { version: version.join(".") }
    }
  }
  throw new CardProtocolError("Incomplete Fedimint card version")
}
