/** @jest-environment node */
// Metro picks a package's files from its `exports` when this option is on for a request.
// React Native 0.88 turned it on everywhere, and transaction history crashed on the
// file it then picked for use-latest-callback. See the notes in metro.config.js.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { resolver } = require("../../metro.config")

const usesExports = (moduleName: string, originModulePath = "/app/index.js") => {
  let used: boolean | undefined
  resolver.resolveRequest(
    {
      originModulePath,
      // eslint-disable-next-line camelcase
      unstable_enablePackageExports: true,
      resolveRequest: (context: { unstable_enablePackageExports: boolean }) => {
        used = context.unstable_enablePackageExports
      },
    },
    moduleName,
    "android",
  )
  return used
}

it("ignores `exports` in ordinary packages", () => {
  for (const name of ["use-latest-callback", "react-native-tab-view", "redux", "./file"])
    expect(usesExports(name)).toBe(false)
})

it("follows them for React Native and Cashu, which need them", () => {
  for (const name of [
    "react-native",
    "react-native/react-private-interface",
    "@react-native/normalize-colors",
    "@cashu/cashu-ts",
  ])
    expect(usesExports(name)).toBe(true)
  expect(usesExports("@noble/curves", "/x/node_modules/@cashu/cashu-ts/lib/a.js")).toBe(
    true,
  )
})
