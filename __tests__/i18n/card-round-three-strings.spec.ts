import fs from "fs"
import path from "path"

import enSource from "../../app/i18n/en"
import { Translation } from "../../app/i18n/i18n-types"

const en = enSource as Translation

const ROUND_THREE: Record<string, string> = {
  topUpCustom: "Custom",
  topUpSetAmount: "Set amount",
  topUpCustomAmount: "Custom amount",
  pinPadDecimal: "Decimal point",
}

const roundThreeKeys = Object.keys(ROUND_THREE)

describe("card round three strings", () => {
  it("every round-three key is in English, word for word", () => {
    const flashcard = en.FlashcardV2 as Record<string, string>
    for (const key of roundThreeKeys) {
      expect({ key, value: flashcard[key] }).toEqual({
        key,
        value: ROUND_THREE[key],
      })
    }
  })

  it("every translation file carries every round-three key", () => {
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
      for (const key of roundThreeKeys) {
        const value = flashcard[key]
        expect({
          file,
          key,
          ok: typeof value === "string" && value.trim().length > 0,
        }).toEqual({ file, key, ok: true })
      }
    }
  })

  it("no round-three string has an em-dash or the word crypto", () => {
    for (const key of roundThreeKeys) {
      const text = ROUND_THREE[key]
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
