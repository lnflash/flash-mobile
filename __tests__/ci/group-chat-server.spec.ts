import * as fs from "fs"
import * as path from "path"

import {
  GROUP_RELAY_URL,
  isGroupChatAvailable,
} from "@app/screens/chat/GroupChat/constants"

// Group chat has one server address: GROUP_RELAY_URL in
// app/screens/chat/GroupChat/constants.ts. No .env setting feeds it, and every
// group hook and screen is handed its relays (useGroupRelayUrls).

const repoRoot = path.join(__dirname, "../..")
const read = (file: string) => fs.readFileSync(path.join(repoRoot, file), "utf8")
const filesIn = (dir: string, skip?: RegExp): string[] =>
  fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    if (skip?.test(entry.name)) return []
    const file = `${dir}/${entry.name}`
    return entry.isDirectory() ? filesIn(file, skip) : [file]
  })

const GROUP_CODE = "app/screens/chat/GroupChat"
const CONSTANTS = `${GROUP_CODE}/constants.ts`
const groupCode = filesIn(GROUP_CODE)
// The chat screens that could hand relays to group code; their tests make up
// addresses of their own.
const chatCode = filesIn("app/screens/chat", /^__tests__$/)
const appFiles = filesIn("app", /\.(png|jpe?g|gif|webp|ttf|otf|m4a)$/)
const settings = [...filesIn("config"), ".env.example"]

/** The files, of those given, with a line the pattern matches. */
const filesWith = (files: string[], pattern: RegExp, except?: RegExp) =>
  files.filter((file) =>
    read(file)
      .split("\n")
      .some((line) => pattern.test(line) && !except?.test(line)),
  )

describe("isGroupChatAvailable", () => {
  const RELAY = "wss://groups.example.com"

  it("needs both the flag and a wss:// address", () => {
    expect(isGroupChatAvailable(true, RELAY)).toBe(true)
    expect(isGroupChatAvailable(true, "wss://groups.example.com:7447/nip29")).toBe(true)
    expect(isGroupChatAvailable(false, RELAY)).toBe(false)
    expect(isGroupChatAvailable(true, undefined)).toBe(false)
  })

  it("takes anything else for no address", () => {
    for (const relayUrl of [
      "",
      "wss://",
      "ws://groups.example.com",
      "https://groups.example.com",
      "groups.example.com",
      " wss://groups.example.com",
      "wss://groups.example.com and more",
      "wss://someone@groups.example.com",
    ]) {
      expect({ relayUrl, available: isGroupChatAvailable(true, relayUrl) }).toEqual({
        relayUrl,
        available: false,
      })
    }
  })
})

describe("the group chat server", () => {
  it("is not set in this build, so no flag makes group chat available", () => {
    expect(GROUP_RELAY_URL).toBeUndefined()
    expect(isGroupChatAvailable(true, GROUP_RELAY_URL)).toBe(false)
  })

  it("has its address in GROUP_RELAY_URL and nowhere else", () => {
    expect(read(CONSTANTS)).toMatch(
      /^export const GROUP_RELAY_URL: string \| undefined = /m,
    )
    expect(
      filesWith(
        [...chatCode, ...settings],
        /wss?:\/\/\w/i,
        /^export const GROUP_RELAY_URL\b/,
      ),
    ).toEqual([])
  })

  it("is given to every group hook and screen, with no default to fall back on", () => {
    const defaulted = /relayUrls(:\s*string\[\])?\s*=\s*\[/
    const optional = /relayUrls\?\s*:/
    expect(filesWith(chatCode, defaulted)).toEqual([])
    expect(filesWith(chatCode, optional)).toEqual([])
  })

  it("is not read from .env", () => {
    expect(filesWith(groupCode, /react-native-config|"@env"|process\.env/)).toEqual([])
    expect(filesWith(settings, /NIP29|GROUP_?(RELAY|CHAT|SERVER)/i)).toEqual([])
  })

  it("is not at 0xchat", () => {
    expect(filesWith([...appFiles, ...settings], /0xchat/i)).toEqual([])
  })
})

describe("config/embedded-settings.json", () => {
  it("lists neither NIP29_RELAY_URL nor NIP29_SUPPORT_GROUP_ID", () => {
    const list = JSON.parse(read("config/embedded-settings.json")) as Record<
      "every" | "debugOnly" | "localBundleOnly",
      string[]
    >
    const names = [...list.every, ...list.debugOnly, ...list.localBundleOnly]

    expect(names).not.toContain("NIP29_RELAY_URL")
    expect(names).not.toContain("NIP29_SUPPORT_GROUP_ID")
  })
})
