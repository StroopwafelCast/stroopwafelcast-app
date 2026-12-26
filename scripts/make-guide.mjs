// Writes a made-up XMLTV guide for the test server's four channels: half-hour programmes from 2 hours back to 3 days ahead.
//   node scripts/make-guide.mjs <out file>
import { writeFileSync } from "node:fs"

const CHANNELS = ["Een", "Twee", "Drie", "Vier"]
const TITLES = ["Morning Lights", "The Paper Boat", "Harbour News", "A Garden in Glass", "Seven Bridges", "The Long Way to the Lighthouse"]
const HALF_HOUR = 30 * 60_000
const start = Math.floor(Date.now() / HALF_HOUR) * HALF_HOUR - 4 * HALF_HOUR
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:T]/g, "").slice(0, 14) + " +0000"

const programmes = CHANNELS.flatMap((channel, c) =>
  Array.from({ length: 3 * 48 + 4 }, (_, i) => {
    const title = TITLES[(i + c) % TITLES.length]
    return `  <programme start="${stamp(start + i * HALF_HOUR)}" stop="${stamp(start + (i + 1) * HALF_HOUR)}" channel="${channel.toLowerCase()}.test">
    <title>${title}</title>${i % 2 ? `<sub-title>Part ${i}</sub-title><episode-num system="onscreen">S1 E${i}</episode-num>` : ""}
    <desc>Made up for tests: ${title.toLowerCase()} on ${channel}, about something that never happened.</desc><category>Test</category>
  </programme>`
  })
)
writeFileSync(
  process.argv[2],
  `<?xml version="1.0" encoding="UTF-8"?>
<tv>
${CHANNELS.map((c) => `  <channel id="${c.toLowerCase()}.test"><display-name>${c}</display-name></channel>`).join("\n")}
${programmes.join("\n")}
</tv>
`
)
