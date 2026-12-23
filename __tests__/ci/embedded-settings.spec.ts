import { spawnSync } from "child_process"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"

// config/embedded-settings.json decides which .env settings a build may copy
// into the app (docs/build-settings.md).

const repoRoot = path.join(__dirname, "../..")
const read = (file: string) => fs.readFileSync(path.join(repoRoot, file), "utf8")
const list = JSON.parse(read("config/embedded-settings.json")) as Record<
  "every" | "debugOnly" | "localBundleOnly",
  string[]
>

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(path.join(repoRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourceFiles(file)
    return /\.[jt]sx?$/.test(entry.name) && !entry.name.endsWith(".d.ts") ? [file] : []
  })

describe("config/embedded-settings.json", () => {
  const native = new Set<string>()
  const bundled = new Set<string>()
  const environment = new Set<string>()
  for (const file of sourceFiles("app")) {
    const source = read(file)
    if (source.includes('from "react-native-config"')) {
      for (const [, name] of source.matchAll(/\bConfig\.(\w+)/g)) native.add(name)
    }
    for (const [, name] of source.matchAll(/\bprocess\.env\b\W*(\w*)/g)) {
      environment.add(name)
    }
    for (const [, names] of source.matchAll(/import \{([^}]*)\} from "@env"/g)) {
      for (const name of names.split(",")) {
        if (name.trim()) bundled.add(name.trim().split(" as ")[0])
      }
    }
  }

  it("lists exactly the settings the app reads", () => {
    expect([...new Set([...native, ...bundled])].sort()).toEqual(
      [...list.every, ...list.debugOnly, ...list.localBundleOnly].sort(),
    )
  })

  // The bundler puts process.env.X into the bundle too, whatever the list says.
  it("is not bypassed through process.env", () => {
    const harmless = ["NODE_ENV", "JEST_WORKER_ID"]
    expect([...environment].filter((name) => !harmless.includes(name))).toEqual([])
  })

  it("keeps debug-only settings out of the JS bundle", () => {
    expect(list.debugOnly.filter((name) => bundled.has(name))).toEqual([])
  })

  it("gives native code no setting that is for the local JS bundle", () => {
    expect(list.localBundleOnly.filter((name) => native.has(name))).toEqual([])
  })
})

describe("the iOS settings generator", () => {
  // The Ruby script the Pods build phase runs, patched to follow the list.
  const generator = "node_modules/react-native-config/ios/ReactNativeConfig"

  const generate = (configuration: string, withList = true) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ios-settings-"))
    try {
      if (withList) {
        fs.mkdirSync(path.join(dir, "config"))
        fs.copyFileSync(
          path.join(repoRoot, "config/embedded-settings.json"),
          path.join(dir, "config/embedded-settings.json"),
        )
      }
      fs.writeFileSync(
        path.join(dir, ".env"),
        "API_KEY=listed-value\nAPP_CHECK_IOS_DEBUG_TOKEN=debug-value\nSOMETHING_ELSE=unlisted-value\n",
      )
      const result = spawnSync(
        "ruby",
        [path.join(repoRoot, generator, "BuildDotenvConfig.rb"), dir, dir],
        {
          encoding: "utf8",
          env: { PATH: process.env.PATH, BUILD_DIR: dir, CONFIGURATION: configuration },
        },
      )
      const generated = ["GeneratedDotEnv.m", "GeneratedInfoPlistDotEnv.h"]
        .map((name) => path.join(dir, name))
        .filter((file) => fs.existsSync(file))
        .map((file) => fs.readFileSync(file, "utf8"))
        .join("\n")
      return { status: result.status, log: result.stdout + result.stderr, generated }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }

  it("embeds only the listed settings in a release build", () => {
    const { status, generated } = generate("Release")

    expect(status).toBe(0)
    expect(generated).toContain("listed-value")
    expect(generated).not.toContain("debug-value")
    expect(generated).not.toContain("unlisted-value")
    expect(generated).not.toContain("SOMETHING_ELSE")
  })

  it("adds the debug-only settings in a debug build", () => {
    const { generated } = generate("Debug")

    expect(generated).toContain("debug-value")
    expect(generated).not.toContain("unlisted-value")
  })

  it("prints no value, and no name it left out, to the build log", () => {
    const { log } = generate("Release")

    expect(log).toContain("Left 2 unlisted setting(s) out of the app")
    expect(log).not.toContain("-value")
    expect(log).not.toContain("SOMETHING_ELSE")
  })

  it("stops the build when the list is missing", () => {
    const { status, generated } = generate("Release", false)

    expect(status).not.toBe(0)
    expect(generated).toBe("")
  })
})

describe("the deploy workflows", () => {
  for (const name of ["android-deploy", "ios-deploy", "ios-alt-deploy"]) {
    it(`${name} publishes no app file when it fails`, () => {
      const step = read(`.github/workflows/${name}.yml`)
        .split(/\n(?= {6}- name:)/)
        .find((text) => text.includes("Upload artifacts on failure"))

      expect(step).toBeDefined()
      expect(step).not.toMatch(/^ +(build|android\/app\/build\/outputs)\/$/m)
    })
  }
})

describe("the Fastfile's store lanes", () => {
  it("check what a build embedded before every upload", () => {
    const fastfile = read("fastlane/Fastfile")
    const uploads = fastfile.match(
      /^ {4}(?:build_app|gradle)\([\s\S]*?^ {4}upload_to_\w+\(/gm,
    )

    expect(uploads).toHaveLength(6)
    for (const upload of uploads ?? []) {
      expect(upload).toMatch(/^ {4}check_embedded_settings\("(ios|android)"\)$/m)
    }
  })
})
