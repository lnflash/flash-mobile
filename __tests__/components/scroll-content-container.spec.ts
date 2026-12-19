// A ScrollView whose content container has `flex: 1` or a fixed `height` is
// pinned to the height of the viewport. Content taller than that draws past
// the bottom edge but cannot be scrolled to, so the screen's last element,
// usually its primary button, is unreachable. That shipped on Send Bitcoin:
// an on-chain send with the fee panel showing pushed Next below the fold with
// nothing to scroll.
//
// `Screen preset="scroll"` now translates those keys itself (see
// scrollContentStyle). This file covers the other way in: every
// `contentContainerStyle` written by hand anywhere under app/.
import fs from "fs"
import path from "path"

import { scrollContentStyle } from "@app/components/screen/screen.presets"

const APP_DIR = path.resolve(__dirname, "../../app")

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(entry.name) && !/\.stories\.tsx?$/.test(entry.name)
      ? [full]
      : []
  })

/** The text between the bracket at `open` and its match, brackets excluded. */
const balanced = (src: string, open: number): string => {
  const pairs: Record<string, string> = { "{": "}", "[": "]", "(": ")" }
  const stack: string[] = []
  for (let i = open; i < src.length; i += 1) {
    const ch = src[i]
    if (pairs[ch]) stack.push(pairs[ch])
    else if (ch === stack[stack.length - 1]) {
      stack.pop()
      if (stack.length === 0) return src.slice(open + 1, i)
    }
  }
  return src.slice(open + 1)
}

/** `body` with every nested bracket group emptied, so only its own keys show. */
const topLevel = (body: string): string => {
  let depth = 0
  let out = ""
  for (const ch of body) {
    if ("{[(".includes(ch)) depth += 1
    if (depth === 0) out += ch
    if ("}])".includes(ch)) depth -= 1
  }
  return out
}

const pinsHeight = (objectBody: string): string[] => {
  const keys = topLevel(objectBody)
  return [
    ...(/(^|[\s,{])flex:\s*[1-9]/.test(keys) ? ["flex"] : []),
    ...(/(^|[\s,{])height:/.test(keys) ? ["height"] : []),
  ]
}

/** Every object literal in `src` assigned to the key `name`. */
const definitionsOf = (src: string, name: string): string[] =>
  [...src.matchAll(new RegExp(`\\b${name}:\\s*\\{`, "g"))].map((m) =>
    balanced(src, (m.index ?? 0) + m[0].length - 1),
  )

const resolveImport = (fromFile: string, spec: string): string | undefined => {
  const base = spec.startsWith("@app/")
    ? path.join(APP_DIR, spec.slice("@app/".length))
    : spec.startsWith(".")
    ? path.resolve(path.dirname(fromFile), spec)
    : undefined
  if (!base) return undefined
  return [".ts", ".tsx", "/index.ts", "/index.tsx"]
    .map((ext) => base + ext)
    .find((candidate) => fs.existsSync(candidate))
}

/**
 * The sources a `styles.name` reference in `file` can come from: the file
 * itself, and any local module it imports (a shared `style.ts`, a `layout`
 * sheet, a `useStyles` hook kept beside the screen).
 */
const styleSources = (file: string, src: string): string[] => [
  src,
  ...[...src.matchAll(/from\s+"([^"]+)"/g)]
    .map((m) => resolveImport(file, m[1]))
    .filter((f): f is string => Boolean(f) && /style|layout/i.test(f as string))
    .map((f) => fs.readFileSync(f, "utf8")),
]

type Finding = { file: string; expression: string; keys: string[] }

const audit = (file: string, src: string): Finding[] => {
  const findings: Finding[] = []
  for (const m of src.matchAll(/contentContainerStyle=\{/g)) {
    const expression = balanced(src, (m.index ?? 0) + m[0].length - 1)
    const keys = new Set<string>()
    // Object literals written inline, alone or inside an array.
    for (const inline of expression.matchAll(/\{/g)) {
      pinsHeight(balanced(expression, inline.index ?? 0)).forEach((k) => keys.add(k))
    }
    // Named styles: `styles.content`, `s.content`, `layout.page`.
    for (const ref of topLevel(expression.replace(/^\[|\]$/g, "")).matchAll(
      /\b[A-Za-z_]\w*\.(\w+)/g,
    )) {
      for (const source of styleSources(file, src)) {
        for (const body of definitionsOf(source, ref[1])) {
          pinsHeight(body).forEach((k) => keys.add(k))
        }
      }
    }
    if (keys.size > 0) {
      findings.push({
        file: path.relative(APP_DIR, file),
        expression: expression.replace(/\s+/g, " ").trim(),
        keys: [...keys],
      })
    }
  }
  return findings
}

describe("scroll content containers", () => {
  it("the audit catches the Send Bitcoin layout", () => {
    const shipped = `
      <ScrollView contentContainerStyle={styles.screenStyle} />
      const useStyles = makeStyles(() => ({
        screenStyle: { padding: 8, flexGrow: 1, flex: 1 },
      }))
    `
    expect(audit("send.tsx", shipped)).toEqual([
      { file: "../send.tsx", expression: "styles.screenStyle", keys: ["flex"] },
    ])
    expect(
      audit("a.tsx", `<FlatList contentContainerStyle={[s.a, { height: "100%" }]} />`),
    ).toHaveLength(1)
  })

  it("the audit leaves growing containers and nested keys alone", () => {
    const fine = `
      <ScrollView contentContainerStyle={[styles.content, { flexGrow: 1, gap: 4 }]} />
      const styles = StyleSheet.create({
        content: { flexGrow: 1, minHeight: "100%", paddingBottom: insets.bottom },
        row: { flex: 1, height: 40 },
      })
    `
    expect(audit("a.tsx", fine)).toEqual([])
  })

  it("no contentContainerStyle under app/ pins its content to the viewport", () => {
    const findings = sourceFiles(APP_DIR).flatMap((file) =>
      audit(file, fs.readFileSync(file, "utf8")),
    )
    // If this fails: replace `flex: 1` with `flexGrow: 1`, and `height` with
    // `minHeight`, on the style named below. The content then still fills a
    // short screen, and scrolls on a tall one.
    expect(findings).toEqual([])
  })
})

describe("scrollContentStyle", () => {
  it("turns flex into flexGrow so short content still fills the screen", () => {
    expect(scrollContentStyle({ flex: 1, padding: 16 })).toEqual({
      flexGrow: 1,
      padding: 16,
    })
  })

  it("turns a fixed height into a minimum height", () => {
    expect(scrollContentStyle([{ height: "100%" }, { gap: 8 }])).toEqual({
      minHeight: "100%",
      gap: 8,
    })
  })

  it("keeps an explicit flexGrow or minHeight over the translated one", () => {
    expect(
      scrollContentStyle({ flex: 1, flexGrow: 2, height: 10, minHeight: 20 }),
    ).toEqual({ flexGrow: 2, minHeight: 20 })
  })

  it("passes ordinary styles through and tolerates none", () => {
    expect(scrollContentStyle({ flexGrow: 1, padding: 4 })).toEqual({
      flexGrow: 1,
      padding: 4,
    })
    expect(scrollContentStyle(undefined)).toEqual({})
  })
})
