import path from "path"
import { transformSync } from "@babel/core"

const build = (envName: string) =>
  transformSync('console.log("wallet id"); console.warn("kept"); run()', {
    envName,
    filename: path.resolve(__dirname, "../../app/sample.js"),
    configFile: path.resolve(__dirname, "../../babel.config.js"),
  })?.code ?? ""

describe("production bundle", () => {
  it("leaves out console.log and keeps warnings", () => {
    expect(build("production")).not.toContain("wallet id")
    expect(build("production")).toContain("kept")
    expect(build("development")).toContain("wallet id")
  })

  it("decodes UTF-8 without the legacy encoding tables", () => {
    jest.isolateModules(() => {
      jest.doMock("@sinonjs/text-encoding/lib/encoding-indexes.js", () =>
        jest.requireActual("../../app/utils/text-encoding-indexes.js"),
      )
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { TextDecoder, TextEncoder } = require("@sinonjs/text-encoding")
      const text = "Zoë paid ₿ 日本 🦊"
      const bytes = new TextEncoder().encode(text)
      expect(new TextDecoder("utf-8", { fatal: true }).decode(bytes)).toBe(text)
      expect(() =>
        new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array([255])),
      ).toThrow(TypeError)
    })
  })
})
