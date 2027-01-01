import * as fs from "fs"
import * as path from "path"

import { GROUP_SERVERS, groupServerFor } from "@app/screens/chat/GroupChat/constants"

// Group chat talks to our own servers only, one for each instance that has
// one: GROUP_SERVERS in app/screens/chat/GroupChat/constants.ts. No .env
// setting feeds it.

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
// Their tests make up addresses of their own.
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

describe("groupServerFor", () => {
  it("needs both the flag and a server for the instance", () => {
    expect(groupServerFor(true, "Main")).toBe(GROUP_SERVERS.Main)
    expect(groupServerFor(true, "Test")).toBe(GROUP_SERVERS.Test)
    expect(groupServerFor(false, "Main")).toBeUndefined()
    expect(groupServerFor(true, "Staging")).toBeUndefined()
    expect(groupServerFor(true, "Local")).toBeUndefined()
    expect(groupServerFor(true, "Custom")).toBeUndefined()
  })
})

describe("the group chat servers", () => {
  const servers = Object.values(GROUP_SERVERS)

  it("are Flash's own, over TLS, and written the way they name themselves", () => {
    expect(servers.map(({ url }) => url)).toEqual([
      "wss://groups.flashapp.me",
      "wss://groups.test.flashapp.me",
    ])
  })

  it("each have keys of their own to sign the room with", () => {
    const keys = servers.flatMap(({ relayPubkeys }) => relayPubkeys)
    expect(keys.every((key) => /^[0-9a-f]{64}$/.test(key))).toBe(true)
    expect(servers.every(({ relayPubkeys }) => relayPubkeys.length > 0)).toBe(true)
    expect(new Set(keys).size).toBe(keys.length)
  })

  // Its key can then be changed without waiting for an app update.
  it("have a spare key for customers' server", () => {
    expect(GROUP_SERVERS.Main?.relayPubkeys).toHaveLength(2)
  })

  it("have their addresses in constants.ts and nowhere else", () => {
    expect(
      filesWith(
        [...chatCode, ...settings].filter((file) => file !== CONSTANTS),
        /wss?:\/\/\w/i,
      ),
    ).toEqual([])
  })

  it("are not read from .env", () => {
    expect(filesWith(groupCode, /react-native-config|"@env"|process\.env/)).toEqual([])
    expect(filesWith(settings, /NIP29|GROUP_?(RELAY|CHAT|SERVER)/i)).toEqual([])
  })

  it("are not at 0xchat", () => {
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
