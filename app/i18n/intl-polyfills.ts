import "@formatjs/intl-getcanonicallocales/polyfill"
import "@formatjs/intl-locale/polyfill"

// Not the package's own "polyfill": to decide whether it is needed, that one
// first matches "en" against its list of every locale, on every launch. Hermes
// has no RelativeTimeFormat at all, so the plain check gives the same answer.
// Each language's words come with it in load-locale.ts.
if (!("RelativeTimeFormat" in Intl)) {
  require("@formatjs/intl-relativetimeformat/polyfill-force")
}
