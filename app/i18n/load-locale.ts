// Loads one language when it is needed. The generated i18n-util.sync.ts builds
// all of them as soon as it loads, which every launch paid for.
//
// Metro's inline requires (metro.config.js) run each import below where it is
// used, so a language stays unread until its line in `languages` is called.

import { initFormatters } from "./formatters"
import type { Locales, Translations } from "./i18n-types"
import { loadedFormatters, loadedLocales } from "./i18n-util"

import af from "./af"
import ar from "./ar"
import ca from "./ca"
import cs from "./cs"
import de from "./de"
import el from "./el"
import en from "./en"
import es from "./es"
import fr from "./fr"
import hr from "./hr"
import hy from "./hy"
import it from "./it"
import ms from "./ms"
import nl from "./nl"
import pt from "./pt"
import qu from "./qu"
import sr from "./sr"
import sw from "./sw"
import th from "./th"
import tr from "./tr"
import vi from "./vi"

type Language = { translation: () => unknown; relativeTimes: () => void }

const languages: Record<Locales, Language> = {
  af: {
    translation: () => af,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/af"),
  },
  ar: {
    translation: () => ar,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/ar"),
  },
  ca: {
    translation: () => ca,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/ca"),
  },
  cs: {
    translation: () => cs,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/cs"),
  },
  de: {
    translation: () => de,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/de"),
  },
  el: {
    translation: () => el,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/el"),
  },
  en: {
    translation: () => en,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/en"),
  },
  es: {
    translation: () => es,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/es"),
  },
  fr: {
    translation: () => fr,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/fr"),
  },
  hr: {
    translation: () => hr,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/hr"),
  },
  hy: {
    translation: () => hy,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/hy"),
  },
  it: {
    translation: () => it,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/it"),
  },
  ms: {
    translation: () => ms,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/ms"),
  },
  nl: {
    translation: () => nl,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/nl"),
  },
  pt: {
    translation: () => pt,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/pt"),
  },
  qu: {
    translation: () => qu,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/qu"),
  },
  sr: {
    translation: () => sr,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/sr"),
  },
  sw: {
    translation: () => sw,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/sw"),
  },
  th: {
    translation: () => th,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/th"),
  },
  tr: {
    translation: () => tr,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/tr"),
  },
  vi: {
    translation: () => vi,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/vi"),
  },
}

/** Call before a language is used: `setLocale`, `i18nObject`, a first render. */
export const loadLocale = (locale: Locales): void => {
  if (loadedLocales[locale]) return

  languages[locale].relativeTimes()
  loadedLocales[locale] = languages[locale].translation() as Translations
  loadedFormatters[locale] = initFormatters(locale)
}
