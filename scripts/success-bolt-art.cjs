// Renders the Flash success bolt's art (app/components/success-animation/art)
// with Chromium, which draws the blur and bevel filters react-native-svg cannot.
// Run: node scripts/success-bolt-art.cjs (needs playwright and sharp).
const path = require("node:path")
const sharp = require("sharp")
const { chromium } = require("playwright")
const out = path.resolve(__dirname, "../app/components/success-animation/art")
const BOLT = "M790 190L754 290H842L802 400"
const LIGHT =
  "M801 170.95A22 22 0 0 0 769.3 182.55L733.3 282.55A22 22 0 0 0 734.06 299.3M790 268H842A22 22 0 0 1 853 270.95M809.5 315L781.32 392.48A22 22 0 0 0 782.95 411"
const L = 'fill="none" stroke-linecap="round" stroke-linejoin="round"'
const VB = "638 135 320 320"
const face = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="${VB}">
<defs>
 <linearGradient id="y" gradientUnits="userSpaceOnUse" x1="722" y1="158" x2="874" y2="432">
  <stop offset="0" stop-color="#FFFBD0"/><stop offset=".28" stop-color="#FFEF3A"/><stop offset=".62" stop-color="#FFD200"/><stop offset="1" stop-color="#F0A800"/></linearGradient>
 <linearGradient id="gloss" gradientUnits="userSpaceOnUse" x1="740" y1="160" x2="860" y2="330">
  <stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".45" stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
 <mask id="edge" maskUnits="userSpaceOnUse" x="600" y="100" width="400" height="400">
  <path d="${BOLT}" ${L} stroke="#fff" stroke-width="64"/>
  <path d="${BOLT}" ${L} stroke="#000" stroke-width="50" transform="translate(-6 -6)"/></mask>
 <mask id="body" maskUnits="userSpaceOnUse" x="600" y="100" width="400" height="400">
  <path d="${BOLT}" ${L} stroke="#fff" stroke-width="64"/></mask>
 <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
 <filter id="soft8" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7"/></filter>
</defs>
<path d="${BOLT}" ${L} stroke="url(#y)" stroke-width="64"/>
<rect x="600" y="100" width="400" height="400" fill="#B97800" fill-opacity=".85" mask="url(#edge)" filter="url(#soft)"/>
<g mask="url(#body)">
 <path d="${BOLT}" ${L} stroke="#FFF59A" stroke-opacity=".9" stroke-width="22" transform="translate(-8 -10)" filter="url(#soft8)"/>
 <polygon points="700,140 900,140 900,250 700,330" fill="url(#gloss)" opacity=".55"/>
</g>
<path d="${LIGHT}" ${L} stroke="#fff" stroke-opacity=".95" stroke-width="7"/>
</svg>`
const side = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="${VB}">
<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="158" x2="0" y2="440">
<stop offset="0" stop-color="#5BF08A"/><stop offset=".5" stop-color="#16AE4C"/><stop offset="1" stop-color="#05652A"/></linearGradient></defs>
<path d="${BOLT}" ${L} stroke="url(#g)" stroke-width="64"/></svg>`
// glow: 2x box so it can spread past the bolt
const GVB = "478 -25 640 640"
const glow = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="${GVB}">
<defs><filter id="b" filterUnits="userSpaceOnUse" x="478" y="-25" width="640" height="640"><feGaussianBlur stdDeviation="34"/></filter>
<radialGradient id="r" cx="798" cy="295" r="300" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFE14A" stop-opacity=".55"/><stop offset=".5" stop-color="#FFD400" stop-opacity=".16"/><stop offset="1" stop-color="#FFD400" stop-opacity="0"/></radialGradient></defs>
<circle cx="798" cy="295" r="300" fill="url(#r)"/>
<path d="${BOLT}" ${L} stroke="#FFE45C" stroke-opacity=".9" stroke-width="90" filter="url(#b)"/></svg>`
;(async () => {
  const b = await chromium.launch()
  const pg = await b.newPage({ viewport: { width: 600, height: 600 } })
  for (const [n, s] of [
    ["face", face],
    ["side", side],
    ["glow", glow],
  ]) {
    await pg.setContent(
      `<html><body style="margin:0;background:transparent">${s}</body></html>`,
    )
    const png = await pg.screenshot({
      omitBackground: true,
      clip: { x: 0, y: 0, width: 600, height: 600 },
    })
    const size = n === "glow" ? 300 : 600
    await sharp(png)
      .resize(size, size)
      .png()
      .toFile(path.join(out, `bolt-${n}.png`))
    if (n === "side")
      await sharp(png)
        .modulate({ brightness: 0.78 })
        .png()
        .toFile(path.join(out, "bolt-side-deep.png"))
  }
  await b.close()
})()
