import "./intl-polyfills"

// we don't use transfiex for this because we don't want the language to be translated.
// for instance, for French we want "Francais", not "French" or "ภาษาฝรั่งเศส"
export const LocaleToTranslateLanguageSelector = {
  af: "Afrikaans",
  ar: "العربية",
  ca: "Catalan",
  cs: "Česky",
  de: "Deutsch",
  en: "English",
  el: "Ελληνικά",
  es: "Español",
  fr: "Français",
  hr: "Hrvatski",
  hy: "Հայերեն",
  it: "Italiano",
  nl: "Nederlands",
  ms: "Bahasa Melayu",
  pt: "Português",
  qu: "Quechua",
  sr: "Српски", 
  sw: "KiSwahili", 
  th: "ไทย",
  tr: "Türkçe",
  vi: "Tiếng Việt",
} as const