import * as fs from "fs"
import * as path from "path"

// The store build writes its own android/gradle.properties, because the signing values
// come from secrets. A switch that is only in the committed file never reaches a release.
const read = (file: string) =>
  fs.readFileSync(path.join(__dirname, "../..", file), "utf8")

const switches = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^(\w+Enabled|android\.[\w.]+)=/.test(line))
    .sort()

it("gives the store build the same switches as every other Android build", () => {
  const committed = switches(read("android/gradle.properties"))
  expect(committed).toContain("edgeToEdgeEnabled=true")
  expect(committed).toContain("android.r8.strictFullModeForKeepRules=false")
  expect(switches(read(".github/workflows/android-deploy.yml"))).toEqual(committed)
  expect(switches(read("android/gradle.properties.example"))).toEqual(committed)
})
