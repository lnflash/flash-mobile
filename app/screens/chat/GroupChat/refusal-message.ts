import type { TranslationFunctions } from "@app/i18n/i18n-types"

import { GroupChatError, RefusalCode } from "./protocol"

/** What a refusal means, in the user's words. */
export const refusalMessage = (code: RefusalCode, LL: TranslationFunctions): string => {
  switch (code) {
    case "clock":
      return LL.GroupChat.checkClock()
    case "notLinked":
      return LL.GroupChat.keyNotLinked()
    case "notActive":
      return LL.GroupChat.accountNotOpen()
    case "banned":
      return LL.GroupChat.youWereRemoved()
    case "keyChanges":
      return LL.GroupChat.tooManyKeyChanges()
    case "tooManyDevices":
      return LL.GroupChat.tooManyDevices()
    case "signInFailed":
      return LL.GroupChat.couldNotSignIn()
    case "slowDown":
      return LL.GroupChat.slowDown()
    case "staffOnly":
      return LL.GroupChat.staffOnly()
    case "newAccount":
      return LL.GroupChat.newAccount()
    case "repeat":
      return LL.GroupChat.alreadyPosted()
    case "tooLarge":
      return LL.GroupChat.tooLong()
    case "gone":
      return LL.GroupChat.alreadyRemoved()
    case "busy":
      return LL.GroupChat.couldNotReach()
    default:
      return LL.GroupChat.notPossible()
  }
}

/** The same for whatever an action of the room failed with. */
export const failureMessage = (error: unknown, LL: TranslationFunctions): string =>
  refusalMessage(error instanceof GroupChatError ? error.refusal.code : "other", LL)
