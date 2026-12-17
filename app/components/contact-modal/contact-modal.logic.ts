import { CONTACT_EMAIL_ADDRESS } from "@app/config"
import { openWhatsAppUrl, resolveWhatsAppSupportUrl } from "@app/utils/external"
import { toastShow } from "@app/utils/toast"
import type { TranslationFunctions } from "@app/i18n/i18n-types"

// Opens the support chat with the message prefilled. The message carries app
// version and device context so support starts triage with facts instead of
// "hi". The number is resolved from the support bridge at tap time (see
// resolveWhatsAppSupportUrl) because it can change without an app release. The
// result is still a wa.me link, so it opens in one tap with the message kept.

// Even a universal link can fail to open — an Android device with no browser
// and no WhatsApp (managed/kiosk builds exist) rejects with no activity to
// handle the intent. Catch it so a button tap never becomes an unhandled
// rejection, and point the user at the email channel that still works.
//
// `currentTranslation` follows the repo convention (near-universal at
// toastShow call sites): without it the toast falls back to English for
// every locale — and this one fires precisely for a user whose support
// attempt just failed, the worst moment to switch languages on them.
export const openWhatsAppAction = (
  message: string,
  currentTranslation?: TranslationFunctions,
) =>
  resolveWhatsAppSupportUrl(message)
    .then(openWhatsAppUrl)
    .catch(() =>
      toastShow({
        message: (translations) =>
          translations.support.whatsappOpenFailed({ email: CONTACT_EMAIL_ADDRESS }),
        currentTranslation,
      }),
    )
