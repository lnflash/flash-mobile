import * as fs from "fs"
import * as path from "path"
import * as ts from "typescript"

// Every module the app imports, looked up the way Metro does it for the app
// that ships. Two things hide a miss from everything else:
//
// - Jest and the type checker read a package's `exports`; metro.config.js
//   keeps those off for most packages, so a path such as "nostr-tools/nip42"
//   is there for them and not for the app.
// - Metro treats an import that is first used inside a `try` as optional. The
//   build passes without the module and the app fails when it gets there.

// metro-resolver is Metro's own, at the version the app is bundled with.
/* eslint-disable @typescript-eslint/no-var-requires, import/no-extraneous-dependencies */
const { resolve } = require("metro-resolver")
const createDefaultContext =
  require("metro-resolver/private/createDefaultContext").default
const { resolver } = require("../../metro.config")
/* eslint-enable @typescript-eslint/no-var-requires, import/no-extraneous-dependencies */

const repoRoot = path.join(__dirname, "../..")

const sourcesIn = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourcesIn(file)
    return /\.(ts|tsx|js|jsx)$/.test(entry.name) &&
      !/\.(stories|d)\.\w+$/.test(entry.name)
      ? [file]
      : []
  })

/** What a file still imports once its types are gone, as Babel leaves it. */
const importsOf = (file: string): string[] => {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.ReactJSX,
      allowJs: true,
    },
  })
  return ts
    .preProcessFile(outputText, true, true)
    .importedFiles.map((each) => each.fileName)
}

const lookup = (file: string) => {
  const stat = fs.statSync(file, { throwIfNoEntry: false })
  if (!stat) return { exists: false }
  return {
    exists: true,
    type: stat.isDirectory() ? "d" : "f",
    realPath: fs.realpathSync(file),
  }
}
const packages = new Map<string, unknown>()
const getPackage = (file: string) => {
  if (!packages.has(file)) {
    packages.set(
      file,
      fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null,
    )
  }
  return packages.get(file)
}
const getPackageForModule = (file: string) => {
  for (let dir = file; path.basename(dir) !== "node_modules"; dir = path.dirname(dir)) {
    const packageJson = getPackage(path.join(dir, "package.json"))
    if (packageJson) {
      return { rootPath: dir, packageJson, packageRelativePath: path.relative(dir, file) }
    }
    if (dir === path.dirname(dir)) break
  }
  return null
}
const resolveAsset = (dir: string, name: string, extension: string) => {
  const found = ["", "@1.5x", "@2x", "@3x", "@4x"]
    .map((scale) => path.join(dir, `${name}${scale}${extension}`))
    .filter((file) => fs.existsSync(file))
  return found.length > 0 ? found : null
}

const metroFinds = (from: string, name: string, platform: string): boolean => {
  const context = createDefaultContext(
    {
      ...resolver,
      allowHaste: false,
      assetExts: new Set(resolver.assetExts),
      customResolverOptions: {},
      dev: false,
      doesFileExist: (file: string) => lookup(file).type === "f",
      fileSystemLookup: lookup,
      getPackage,
      getPackageForModule,
      isESMImport: false,
      mainFields: resolver.resolverMainFields,
      originModulePath: from,
      preferNativePlatform: true,
      resolveAsset,
      resolveHasteModule: () => undefined,
      resolveHastePackage: () => undefined,
      // eslint-disable-next-line camelcase
      unstable_logWarning: () => undefined,
    },
    { name, data: {} },
  )
  try {
    resolve(context, name, platform)
    return true
  } catch {
    return false
  }
}

// babel.config.js turns "@app/…" into a path before Metro sees it.
const asBabelLeavesIt = (from: string, name: string) => {
  if (!name.startsWith("@app/")) return name
  const target = path.relative(
    path.dirname(from),
    path.join(repoRoot, "app", name.slice(5)),
  )
  return target.startsWith(".") ? target : `./${target}`
}

it("Metro finds every module the app imports", () => {
  const missing = [
    path.join(repoRoot, "index.js"),
    ...sourcesIn(path.join(repoRoot, "app")),
  ]
    .flatMap((file) => importsOf(file).map((name) => ({ file, name })))
    // Babel puts the values of .env in place of this one.
    .filter(({ name }) => name !== "@env")
    .filter(({ file, name }) =>
      ["android", "ios"].some(
        (platform) => !metroFinds(file, asBabelLeavesIt(file, name), platform),
      ),
    )
    .map(({ file, name }) => `${path.relative(repoRoot, file)}: ${name}`)

  expect(missing).toEqual([])
})

it("misses what only a package's exports lead to", () => {
  const from = path.join(repoRoot, "app/app.tsx")
  expect(metroFinds(from, "nostr-tools", "android")).toBe(true)
  expect(metroFinds(from, "nostr-tools/nip42", "android")).toBe(false)
})
