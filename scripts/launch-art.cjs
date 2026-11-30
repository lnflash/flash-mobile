// Bake the launch artwork at build time, with transparent margins inside Android's icon mask.
const path = require("node:path")
const fs = require("node:fs/promises")
const sharp = require("sharp")

process.chdir(path.resolve(__dirname, ".."))
const artwork = "app/assets/logo/launch-wordmark.svg"
const ios = "ios/LNFlash/Images.xcassets/BootSplashLogo.imageset"
const android = "android/app/src/main/res"

async function render(scale) {
  const width = 192 * scale
  const height = 88 * scale
  return sharp(artwork, { density: 72 * scale * 2 })
    .resize(width, height)
    .png({ palette: true, colors: 256, dither: 0 })
    .toBuffer()
}

async function main() {
  for (const [density, scale] of Object.entries({
    mdpi: 1,
    hdpi: 1.5,
    xhdpi: 2,
    xxhdpi: 3,
    xxxhdpi: 4,
  })) {
    const logo = await render(scale)
    const size = 288 * scale
    await sharp({
      create: { width: size, height: size, channels: 4, background: "#0000" },
    })
      .composite([{ input: logo, gravity: "center" }])
      .png({ palette: true, colors: 256, dither: 0 })
      .toFile(path.join(android, "mipmap-" + density, "bootsplash_logo.png"))
    if (Number.isInteger(scale) && scale <= 3) {
      const suffix = scale === 1 ? "" : "@" + scale + "x"
      await fs.writeFile(path.join(ios, "bootsplash_logo" + suffix + ".png"), logo)
      await fs.writeFile(path.join("app/assets/logo", "launch" + suffix + ".png"), logo)
    }
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
