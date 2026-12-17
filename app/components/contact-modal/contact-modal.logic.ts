import { CONTACT_EMAIL_ADDRESS } from "@app/config"
import { Linking } from "react-native"
import { openWhatsAppUrl, resolveWhatsAppSupportUrl } from "@app/utils/external"
import { toastShow } from "@app/utils/toast"
import type { TranslationFunctions } from "@app/i18n/i18n-types"

// Every WhatsApp support button goes through this one action. The message
// (app version and device context, or empty for the plain buttons) is prefilled
// so support starts triage with facts instead of "hi". The number is resolved
// from the support bridge at tap time (see resolveWhatsAppSupportUrl) because
// it can change without an app release; the result is still a wa.me link, so it
// opens in one tap with the message kept.
//
// Even a universal link can fail to open: an Android device with no browser
// and no WhatsApp (managed/kiosk builds exist) rejects with no activity to
// handle the intent. Catch it so a button tap never becomes an unhandled
// rejection, and point the user at the email channel that still works.
//
// `currentTranslation` follows the repo convention at toastShow call sites:
// without it the toast falls back to English for every locale, and this one
// fires for a user whose support attempt just failed.
//
// A second tap while the first is still resolving (up to 3 s) is ignored.
let inFlight: Promise<void> | undefined

export const openWhatsAppAction = (
  message: string,
  currentTranslation?: TranslationFunctions,
): Promise<void> => {
  if (inFlight) return Promise.resolve()
  const run = resolveWhatsAppSupportUrl(message)
    .then(openWhatsAppUrl)
    .catch(() =>
      toastShow({
        message: (translations) =>
          translations.support.whatsappOpenFailed({ email: CONTACT_EMAIL_ADDRESS }),
        currentTranslation,
      }),
    )
    .finally(() => {
      inFlight = undefined
    })
  inFlight = run
  return run
}

// Plain support email, used where WhatsApp is hidden and email is the only
// contact. With no mail app the open rejects; show the address so the user can
// still reach support. Never rejects.
export const openSupportEmailAction = (
  currentTranslation?: TranslationFunctions,
): Promise<void> =>
  Linking.openURL(`mailto:${CONTACT_EMAIL_ADDRESS}`).catch(() =>
    toastShow({ message: CONTACT_EMAIL_ADDRESS, currentTranslation }),
  )
