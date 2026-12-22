import { execFileSync } from "child_process"
import * as fs from "fs"
import * as path from "path"

// The repo is public, and android/gradle.properties once carried the release
// keystore password. Signing values belong in GitHub secrets (deploys) or
// ~/.gradle/gradle.properties (builds made by hand).

const repoRoot = path.join(__dirname, "../..")

const git = (...args: string[]): string[] =>
  execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" })
    .split("\n")
    .filter(Boolean)

describe("Android signing secrets", () => {
  it("are not in the committed Gradle properties", () => {
    const files = git("ls-files", "*gradle.properties")
    expect(files).toContain("android/gradle.properties")
    // Names only, so that a failure never prints a value into public CI logs.
    const withSecrets = files.filter((file) =>
      /^\s*(?:MYAPP_UPLOAD_\w+|[\w.]*password)\s*[=:]/im.test(
        fs.readFileSync(path.join(repoRoot, file), "utf8"),
      ),
    )
    expect(withSecrets).toEqual([])
  })

  it("have no committed keystore", () => {
    expect(git("ls-files", "*.jks", "*.keystore")).toEqual([])
  })
})
