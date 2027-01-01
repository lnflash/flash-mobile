import type { GaloyInstanceName } from "@app/config"

/** One group chat server: a server of ours that holds one room. */
export type GroupServer = {
  /**
   * wss:// and the host, exactly as the server names itself: signing in signs
   * this text, and the server refuses any other.
   */
  url: string
  /**
   * The public keys the server may sign the room's details with: the one in
   * use, then a spare if there is one. The room's name, its staff and who may
   * post are taken from these keys only.
   */
  relayPubkeys: readonly string[]
  roomId: string
}

/**
 * The group chat servers, by the instance the app is signed in to: an account
 * exists on one instance only, and its server knows no other. This is the one
 * place a release sets an address; nothing in .env or Remote Config can
 * supply one. An instance without an entry has no group chat.
 */
export const GROUP_SERVERS: Partial<Record<GaloyInstanceName, GroupServer>> = {
  Main: {
    url: "wss://groups.flashapp.me",
    relayPubkeys: [
      "161f283f1853438793f6b8bcc71b125aeab4a90093a3de882036d60d39a4af6e",
      "9a00b7b4d7427610acd591c80ee63a5310ae25e6d8ed5dd998b4ec0b590db69c",
    ],
    roomId: "flashcommunity",
  },
  Test: {
    url: "wss://groups.test.flashapp.me",
    relayPubkeys: ["61694d83e2fa5926715cd3e735cdf02b434595f693ce81536843c31695feb932"],
    roomId: "flashcommunity",
  },
}

/**
 * The server group chat uses, or undefined when there is no group chat:
 * Remote Config's `groupChatEnabled` is off, or the instance has no server.
 * Without a server nothing of group chat is shown and nothing connects.
 */
export const groupServerFor = (
  groupChatEnabled: boolean,
  instanceId: GaloyInstanceName,
): GroupServer | undefined => (groupChatEnabled ? GROUP_SERVERS[instanceId] : undefined)
