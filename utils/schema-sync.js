#!/usr/bin/env node
/* eslint-disable no-console, no-undef, @typescript-eslint/no-var-requires */
// Keeps app/graphql/public-schema.graphql an exact copy of the backend's
// public schema at one named backend release.
//
// The backend (lnflash/flash) generates src/graphql/public/schema.graphql from
// its resolvers and its CI refuses a commit where the two disagree, so that
// file at a release tag is the schema that release serves. This script copies
// it; nobody edits the snapshot by hand. Fields the app needs before a release
// carries them go in app/graphql/unreleased-schema.graphql.
//
//   yarn schema:pull            copy the latest backend release
//   yarn schema:pull 0.9.116    copy a named release
//   yarn schema:check           is the snapshot still identical to its release?
//   yarn schema:status          pinned release and latest release
//   yarn schema:check-unreleased   is anything in unreleased-schema.graphql
//                                  already in the snapshot?
//
// Exit codes: 0 fine, 1 the snapshot differs, 2 the backend could not be read.
// A read failure and a difference must never look alike in CI.

const fs = require("fs")
const path = require("path")

const REPO = "lnflash/flash"
const SCHEMA_PATH = "src/graphql/public/schema.graphql"
const SNAPSHOT = path.join(__dirname, "../app/graphql/public-schema.graphql")
const VERSION_FILE = path.join(__dirname, "../app/graphql/public-schema.version")
const UNRELEASED = path.join(__dirname, "../app/graphql/unreleased-schema.graphql")

// Release tags are bare semver. The version goes into a URL, so nothing else
// is accepted.
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/u

class ReadError extends Error {}

const assertVersion = (version, where) => {
  if (!VERSION_PATTERN.test(version)) {
    throw new ReadError(`${where} is "${version}", expected a release like 0.9.116`)
  }
  return version
}

const pinnedVersion = () =>
  assertVersion(fs.readFileSync(VERSION_FILE, "utf8").trim(), "public-schema.version")

const get = async (url, headers = {}) => {
  let response
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(30000) })
  } catch (err) {
    throw new ReadError(`could not reach ${url}: ${err.message}`)
  }
  if (!response.ok) throw new ReadError(`${url} answered HTTP ${response.status}`)
  return response.text()
}

const latestVersion = async () => {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN
  const headers = { accept: "application/vnd.github+json" }
  if (token) headers.authorization = `Bearer ${token}`
  const body = await get(`https://api.github.com/repos/${REPO}/releases/latest`, headers)
  let tag
  try {
    tag = JSON.parse(body).tag_name
  } catch {
    throw new ReadError("the latest release answer was not JSON")
  }
  return assertVersion(String(tag), "the latest backend release tag")
}

const fetchSchema = async (version) => {
  const sdl = await get(
    `https://raw.githubusercontent.com/${REPO}/${version}/${SCHEMA_PATH}`,
  )
  if (!sdl.includes("type Query")) {
    throw new ReadError(`the schema fetched for ${version} has no Query type`)
  }
  return sdl
}

// Names declared in unreleased-schema.graphql that the snapshot now has too.
// The schema tools merge identical duplicates without a word, so a released
// field would otherwise sit in the unreleased file for good.
const releasedButStillListed = () => {
  if (!fs.existsSync(UNRELEASED)) return []
  const { parse } = require("graphql")
  const snapshot = new Map(
    parse(fs.readFileSync(SNAPSHOT, "utf8")).definitions.map((d) => [
      d.name && d.name.value,
      d,
    ]),
  )
  const members = (d) => [...(d.fields || []), ...(d.values || [])]
  const found = []
  for (const d of parse(fs.readFileSync(UNRELEASED, "utf8")).definitions) {
    const name = d.name && d.name.value
    const released = snapshot.get(name)
    if (released && !d.kind.endsWith("Extension")) {
      found.push(name)
    } else if (released) {
      const have = new Set(members(released).map((m) => m.name.value))
      for (const m of members(d)) {
        if (have.has(m.name.value)) found.push(`${name}.${m.name.value}`)
      }
    }
  }
  return found
}

const checkUnreleased = () => {
  const found = releasedButStillListed()
  if (found.length === 0) {
    console.log("Nothing in unreleased-schema.graphql is in the snapshot.")
    return 0
  }
  console.error(
    "The backend release in public-schema.graphql already has these, so delete " +
      `them from app/graphql/unreleased-schema.graphql: ${found.join(", ")}`,
  )
  return 1
}

const pull = async (requested) => {
  const version = requested
    ? assertVersion(requested, "the requested release")
    : await latestVersion()
  const sdl = await fetchSchema(version)
  // Refuse to write something that is not a schema.
  require("graphql").buildSchema(sdl)
  fs.writeFileSync(SNAPSHOT, sdl)
  fs.writeFileSync(VERSION_FILE, `${version}\n`)
  console.log(`public-schema.graphql is now backend release ${version}.`)
  console.log("Next: yarn dev:codegen && yarn graphql-check, then commit all of it.")
  return checkUnreleased()
}

const check = async () => {
  const version = pinnedVersion()
  const expected = await fetchSchema(version)
  if (fs.readFileSync(SNAPSHOT, "utf8") === expected) {
    console.log(`public-schema.graphql is identical to backend release ${version}.`)
    return 0
  }
  console.error(
    `public-schema.graphql differs from backend release ${version}. It is a copy, ` +
      "not a file to edit: run `yarn schema:pull` to restore it, and put fields " +
      "the backend has not released in app/graphql/unreleased-schema.graphql.",
  )
  return 1
}

const status = async () => {
  const pinned = pinnedVersion()
  const latest = await latestVersion()
  console.log(`pinned=${pinned}`)
  console.log(`latest=${latest}`)
  console.log(`behind=${pinned !== latest}`)
}

const main = async () => {
  const [command, arg] = process.argv.slice(2)
  if (command === "pull") return pull(arg)
  if (command === "check") return check()
  if (command === "status") return status()
  if (command === "check-unreleased") return checkUnreleased()
  console.error(
    "usage: schema-sync.js pull [release] | check | status | check-unreleased",
  )
  return 1
}

main().then(
  (code) => process.exit(code || 0),
  (err) => {
    if (err instanceof ReadError) {
      console.error(
        `Could not read the backend schema (not a schema difference): ${err.message}`,
      )
      process.exit(2)
    }
    console.error(err)
    process.exit(1)
  },
)
