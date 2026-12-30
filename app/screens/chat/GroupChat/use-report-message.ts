import { nip19 } from "nostr-tools"

import { SUPPORT_CHAT_PUBKEY } from "@app/config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { getSigner } from "@app/nostr/signer"
import { Rumor, sendNip17Message, withSendState } from "@app/utils/nostr"

import { useChatContext, useChatMessages } from "../chatContext"
import type { RoomMessage } from "./protocol"

/**
 * Reports a group message by telling Flash Support about it, in the user's
 * own private conversation with them: the group server takes no reports, and
 * there the user sees what was sent and can be answered. Resolves with
 * whether it was sent.
 */
export const useReportMessage = () => {
  const { LL } = useI18nContext()
  const { userPublicKey } = useChatContext()
  const { setRumors } = useChatMessages()

  const put = (rumor: Rumor) =>
    setRumors((all) => [...all.filter((each) => each.id !== rumor.id), rumor])

  return async (message: RoomMessage): Promise<boolean> => {
    if (!userPublicKey) return false
    const text = LL.GroupChat.reportText({
      text: message.text,
      author: nip19.npubEncode(message.authorId),
      id: message.id,
    })
    const recipients = [userPublicKey, SUPPORT_CHAT_PUBKEY]
    let created: Rumor | undefined
    try {
      const { outputs } = await sendNip17Message(
        recipients,
        text,
        new Map(),
        await getSigner(),
        undefined,
        undefined,
        (rumor) => {
          created = rumor
          put(withSendState(rumor, "pending"))
        },
      )
      // Each of the two gets a copy of their own. Support's is the one that
      // counts, and the answer does not say which is which.
      const sent =
        outputs.length === recipients.length &&
        outputs.every(({ acceptedRelays }) => acceptedRelays.length > 0)
      if (created) put(withSendState(created, sent ? undefined : "failed"))
      return sent
    } catch {
      if (created) put(withSendState(created, "failed"))
      return false
    }
  }
}
