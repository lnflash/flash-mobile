/* eslint-disable @typescript-eslint/no-var-requires -- read when used, see below */
// Loads one language when it is needed. The generated i18n-util.sync.ts builds
// all of them as soon as it loads, which every launch paid for.
//
// `require`, not an import at the top: Metro moves only named imports to where
// they are used (inlineRequires), and runs a default import at once.

import { initFormatters } from "./formatters"
import type { Locales, Translations } from "./i18n-types"
import { loadedFormatters, loadedLocales } from "./i18n-util"

type Language = { translation: () => unknown; relativeTimes: () => void }

const languages: Record<Locales, Language> = {
  af: {
    translation: () => require("./af").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/af"),
  },
  ar: {
    translation: () => require("./ar").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/ar"),
  },
  ca: {
    translation: () => require("./ca").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/ca"),
  },
  cs: {
    translation: () => require("./cs").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/cs"),
  },
  de: {
    translation: () => require("./de").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/de"),
  },
  el: {
    translation: () => require("./el").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/el"),
  },
  en: {
    translation: () => require("./en").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/en"),
  },
  es: {
    translation: () => require("./es").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/es"),
  },
  fr: {
    translation: () => require("./fr").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/fr"),
  },
  hr: {
    translation: () => require("./hr").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/hr"),
  },
  hy: {
    translation: () => require("./hy").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/hy"),
  },
  it: {
    translation: () => require("./it").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/it"),
  },
  ms: {
    translation: () => require("./ms").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/ms"),
  },
  nl: {
    translation: () => require("./nl").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/nl"),
  },
  pt: {
    translation: () => require("./pt").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/pt"),
  },
  qu: {
    translation: () => require("./qu").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/qu"),
  },
  sr: {
    translation: () => require("./sr").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/sr"),
  },
  sw: {
    translation: () => require("./sw").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/sw"),
  },
  th: {
    translation: () => require("./th").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/th"),
  },
  tr: {
    translation: () => require("./tr").default,
    relativeTimes: () => require("@formatjs/intl-relativetimeformat/locale-data/tr"),
  },
  vi: {
    translation: () => require("./vi").default,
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
