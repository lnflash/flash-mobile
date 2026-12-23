import { readdirSync, readFileSync } from "fs"
import path from "path"

const ROOT = path.resolve(__dirname, "../..")

const readJson = (...file: string[]) =>
  JSON.parse(readFileSync(path.join(ROOT, ...file), "utf8"))

type ModuleConfig = { className?: string }
type Provider = { library: string; className: string }

/** The native modules a library registers with React Native's iOS code generator. */
const providersOf = (library: string): Provider[] => {
  const { codegenConfig } = require(path.join(
    ROOT,
    "node_modules",
    library,
    "package.json",
  ))
  const ios = codegenConfig?.ios ?? {}
  const modules: ModuleConfig[] = Object.values(ios.modules ?? {})
  return [
    ...Object.values<string>(ios.modulesProvider ?? {}),
    ...modules.flatMap(({ className }) => className ?? []),
  ].map((className) => ({ library, className }))
}

const iosSources = (library: string) => {
  const folder = path.join(ROOT, "node_modules", library)
  return (readdirSync(folder, { recursive: true }) as string[])
    .filter((file) => /\.mm?$/.test(file))
    .map((file) => readFileSync(path.join(folder, file), "utf8"))
}

// React Native logs an error at launch for a registered class without
// getTurboModule:, and a debug build shows that as a red screen over the app.
describe("native modules registered for iOS", () => {
  const { dependencies } = readJson("package.json")
  const providers = Object.keys(dependencies).flatMap(providersOf)

  it("finds the libraries that register one", () => {
    expect(providers).not.toHaveLength(0)
  })

  providers.forEach(({ library, className }) => {
    it(`${library}: ${className} has getTurboModule:`, () => {
      const source = iosSources(library).find((text) =>
        new RegExp(`@implementation ${className}\\b`).test(text),
      )
      expect(source).toContain("getTurboModule:")
    })
  })
})
