import fs from "fs"
import path from "path"

import enSource from "../../app/i18n/en"
import { Translation } from "../../app/i18n/i18n-types"

const en = enSource as Translation

const ROUND_TWO: Record<string, string> = {
  setupPinTitle: "Choose a PIN",
  setupPinAgain: "Type it again",
  cardHold: "Hold the card to the back of your phone.",
  cardHoldTop: "Hold the card to the top of your phone.",
  cardKeepHolding: "Keep holding.",
  cardTryAgain: "Try again",
  nfcTurnOn: "Turn on NFC",
  nfcOff: "NFC is off. Turn it on to read the card.",
  pinRow: "PIN",
  amountOnCard: "Amount",
  topUpHoldToCheck: "Hold the card to check the PIN.",
  topUpHoldToLoad: "Hold the card to load {amount}.",
  topUpPayAmount: "Pay {amount}",
  topUpGettingReady: "Getting your money ready…",
  topUpFeeRow: "Fee",
  topUpFromRow: "From",
  topUpGo: "Top up",
  pinOnlyResetShort: "Type the card's PIN. Only an empty card can be reset.",
  pinOnlyResetHoldShort: "Hold the card until the reset is done.",
}

const roundTwoKeys = Object.keys(ROUND_TWO)

describe("card round two strings", () => {
  it("every round-two key is in English, word for word", () => {
    const flashcard = en.FlashcardV2 as Record<string, string>
    for (const key of roundTwoKeys) {
      expect({ key, value: flashcard[key] }).toEqual({
        key,
        value: ROUND_TWO[key],
      })
    }
  })

  it("every translation file carries every round-two key", () => {
    const translationsDir = path.join(process.cwd(), "app/i18n/raw-i18n/translations")
    const files = fs.readdirSync(translationsDir).filter((file) => file.endsWith(".json"))

    expect(files.length).toBeGreaterThan(0)

    for (const file of files) {
      const data = JSON.parse(fs.readFileSync(path.join(translationsDir, file), "utf8"))
      const flashcard = data.FlashcardV2 as Record<string, unknown>
      expect({ file, hasBlock: Boolean(flashcard) }).toEqual({
        file,
        hasBlock: true,
      })
      for (const key of roundTwoKeys) {
        const value = flashcard[key]
        expect({
          file,
          key,
          ok: typeof value === "string" && value.trim().length > 0,
        }).toEqual({ file, key, ok: true })
      }
    }
  })

  it("no round-two string has an em-dash or the word crypto", () => {
    for (const key of roundTwoKeys) {
      const text = ROUND_TWO[key]
      expect({ key, emDash: text.includes("—") }).toEqual({
        key,
        emDash: false,
      })
      expect({ key, crypto: /crypto/i.test(text) }).toEqual({
        key,
        crypto: false,
      })
    }
  })
})
