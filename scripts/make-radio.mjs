// Internet radio for the test server: three made-up stations, each a tone as an endless MP3 with made-up titles (ICY), and
// their playlist at /stations.m3u. Usage: node scripts/make-radio.mjs <ffmpeg> <port>
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';

const [ffmpeg, port] = process.argv.slice(2);
const BITRATE = 128_000;
const META_EVERY = 16_000;
const TITLE_SECONDS = 20;

const stations = [
  { id: 'wexley', name: 'Radio Wexley', group: 'Pop', hz: 330, titles: ['Oda Fenwick - Paper Lanterns', 'The Mossgate Four - Slow Harbour'] },
  { id: 'brannoch', name: 'Brannoch Jazz', group: 'Jazz', hz: 262, titles: ['Ilse Varrow Trio - Blue Kettle', 'Tobin Hale - Nine Past Nine'] },
  { id: 'tolvane', name: 'Tolvane News', group: 'News', hz: 440, titles: ['The morning report'] },
].map((s) => ({
  ...s,
  mp3: execFileSync(ffmpeg, [
    ...['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=${s.hz}:duration=20`],
    ...['-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3', '-'],
  ]),
}));

function stream(station, request, response) {
  const icy = request.headers['icy-metadata'] === '1';
  response.writeHead(200, { 'Content-Type': 'audio/mpeg', 'icy-name': station.name, ...(icy ? { 'icy-metaint': META_EVERY } : {}) });
  let at = 0;
  let untilMeta = META_EVERY;
  const send = (bytes) => {
    for (let left = bytes; left > 0; ) {
      const size = Math.min(left, station.mp3.length - at, icy ? untilMeta : left);
      response.write(station.mp3.subarray(at, at + size));
      at = (at + size) % station.mp3.length;
      left -= size;
      untilMeta -= size;
      if (icy && untilMeta === 0) {
        const title = station.titles[Math.floor(Date.now() / 1000 / TITLE_SECONDS) % station.titles.length];
        const text = Buffer.from(`StreamTitle='${title}';`);
        const meta = Buffer.alloc(1 + Math.ceil(text.length / 16) * 16);
        meta[0] = Math.ceil(text.length / 16);
        text.copy(meta, 1);
        response.write(meta);
        untilMeta = META_EVERY;
      }
    }
  };
  send(BITRATE / 2); // 4 s ahead, as real stations do
  const timer = setInterval(() => send(BITRATE / 8 / 4), 250);
  request.on('close', () => clearInterval(timer));
}

createServer((request, response) => {
  if (request.url === '/stations.m3u') {
    const lines = stations.map((s) => `#EXTINF:-1 group-title="${s.group}",${s.name}\nhttp://127.0.0.1:${port}/${s.id}`);
    response.writeHead(200, { 'Content-Type': 'audio/x-mpegurl' }).end(`#EXTM3U\n${lines.join('\n')}\n`);
    return;
  }
  const station = stations.find((s) => request.url === `/${s.id}`);
  if (station) stream(station, request, response);
  else response.writeHead(404).end();
}).listen(Number(port), '127.0.0.1');
