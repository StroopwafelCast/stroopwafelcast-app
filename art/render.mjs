// Draws the app's icons from the logo into ../assets/images: the launcher icon, Android's adaptive icon (foreground,
// monochrome) and the splash's mark.
// Run: cd art && npm ci && npm run render  (headless Chromium from Playwright).
// mark.svg is a copy of the server repo's web/src/assets/stroopwafelcast-mark.svg, which its scripts/render-logo.mjs
// draws: when the logo changes, copy it again and run this.
import { readFileSync } from "node:fs"
import { chromium } from "playwright"

const here = (path) => new URL(path, import.meta.url).pathname
const source = readFileSync(here("mark.svg"), "utf8")
const mark = source.match(/<g transform="scale\(1\)">([\s\S]*)<\/g><\/svg>/)[1]
// The waffle with its play button, without the broadcast arcs, centred: the launcher icons, where Android crops the
// mark into a circle or a rounded square and the arcs looked cut off.
const waffle = mark
  .match(/^([\s\S]*?<\/defs>)\s*<g transform="translate\(-6 6\)">([\s\S]*?)<\/g>\s*<g transform="translate\(-6 6\)"/)
  .slice(1, 3)
  .join("<g>") + "</g>"

// The mark `size` px square, drawn at `scale` of its box, on `background` if given.
// With `single`, in one colour: what is light (the waffle, the play button, the arcs) white, the dark middle cut out.
const markSvg = (size, { background, scale = 1, single = false, art = mark } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-50 -50 100 100">` +
  (single
    ? `<filter id="one"><feColorMatrix type="luminanceToAlpha"/>` +
      `<feComponentTransfer result="shape"><feFuncA type="discrete" tableValues="0 1 1 1 1 1 1 1 1 1"/>` +
      `</feComponentTransfer><feFlood flood-color="#fff"/><feComposite in2="shape" operator="in"/></filter>`
    : "") +
  (background ? `<rect x="-50" y="-50" width="100" height="100" fill="${background}"/>` : "") +
  `<g transform="scale(${scale})"${single ? ' filter="url(#one)"' : ""}>${art}</g></svg>`

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1200, height: 1200 } })
async function png(file, html) {
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block}</style>${html}`)
  await page.locator("svg").screenshot({ path: here(`../assets/images/${file}`), omitBackground: true })
}
const dark = "#1c120a"

// The launcher icon (and the Play listing's), square on the dark brown; Android rounds it itself.
await png("icon.png", markSvg(1024, { background: dark, scale: 1.05, art: waffle }))
// Adaptive icon layers: 108 dp with the middle 66 dp always shown (a circle 61 % of the box across, at its narrowest),
// so the waffle (80 of the 100 units) is scaled to fill most of that.
await png("android-icon-foreground.png", markSvg(1024, { scale: 0.72, art: waffle }))
// Themed icons: Android tints the shape, so the waffle in one colour.
await png("android-icon-monochrome.png", markSvg(1024, { scale: 0.72, single: true, art: waffle }))
// The splash's mark (on the app's background colour, app.config.ts).
await png("splash-icon.png", markSvg(512, { scale: 0.96 }))

await browser.close()
