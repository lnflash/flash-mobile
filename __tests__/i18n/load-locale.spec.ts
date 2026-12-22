// A launch loads English and the user's language, not all of them.
import { readFileSync } from "fs"
import path from "path"

import { i18nObject, loadedLocales, locales } from "@app/i18n/i18n-util"
import { loadLocale } from "@app/i18n/load-locale"

describe("loadLocale", () => {
  it("loads only the language asked for", () => {
    loadLocale("en")
    loadLocale("es")
    expect(Object.keys(loadedLocales).sort()).toEqual(["en", "es"])
    expect(i18nObject("es").common.back()).not.toBe(i18nObject("en").common.back())
  })

  it("can load every language the app offers", () => {
    locales.forEach(loadLocale)
    expect(Object.keys(loadedLocales).sort()).toEqual([...locales].sort())
  })

  it("is what the app uses, not the generated file that builds them all", () => {
    const app = path.join(__dirname, "../../app")
    const users = ["app.tsx", "graphql/client.tsx", "live-status/server-flights.ts"]
    users.forEach((file) =>
      expect(readFileSync(path.join(app, file), "utf8")).not.toContain("i18n-util.sync"),
    )
  })
})
