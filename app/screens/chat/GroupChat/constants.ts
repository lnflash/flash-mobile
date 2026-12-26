/**
 * The group chat server this build talks to. This is the one place a release
 * sets the address; nothing in .env or Remote Config can supply one. While it
 * is undefined the build has no group chat.
 */
export const GROUP_RELAY_URL: string | undefined = undefined

// wss:// and a host name, with an optional port and path, and nothing else.
const RELAY_URL = /^wss:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?(\/[\w./~-]*)?$/i

/**
 * Whether group chat is available: Remote Config's `groupChatEnabled` is on
 * and the build has a valid wss:// group server address. Either one alone
 * shows nothing and connects to nothing.
 */
export const isGroupChatAvailable = (
  groupChatEnabled: boolean,
  relayUrl: string | undefined,
): relayUrl is string =>
  groupChatEnabled && typeof relayUrl === "string" && RELAY_URL.test(relayUrl)

// Verbose NIP-29 logging, gated to dev builds so signed events / relay chatter
// never hit production logs.
export const nip29Log = (...args: unknown[]) => {
  if (__DEV__) console.log("[nip29]", ...args)
}
export const nip29Warn = (...args: unknown[]) => {
  if (__DEV__) console.warn("[nip29]", ...args)
}

// NIP-29 roles as declared by the relay's kind 39003 event. The relay honors
// only these role labels; an unknown label like "admin" is stored but granted
// no permissions. Both king and bishop can delete events (kind 9005); only
// king can promote other users.
export const NIP29_ROLE_KING = "king"
export const NIP29_ROLE_BISHOP = "bishop"
export type Nip29Role = typeof NIP29_ROLE_KING | typeof NIP29_ROLE_BISHOP
