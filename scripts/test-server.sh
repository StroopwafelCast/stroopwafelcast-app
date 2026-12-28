#!/usr/bin/env bash
# A StroopwafelCast server for trying the app: the server repo's API (built from ../stroopwafelcast, or $SERVER) on a scratch
# data folder with generated media under invented names, on http://localhost:5197 (the emulator: http://10.0.2.2:5197).
# Live TV: the server's simulated TV stick (its web/e2e/make-dvb.mjs, needs Node), with four made-up channels and a
# made-up guide. Radio: three made-up internet stations (make-radio.mjs, on port 5198). TMDB, the real TV stick, the RTL-SDR and discovery are off. Sign in with tester / tester-password.
# Usage: scripts/test-server.sh [work folder, default /tmp/stroopwafelcast-app-test]. Stop it with Ctrl+C.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERVER="$(cd "${SERVER:-$ROOT/../stroopwafelcast}" && pwd)"
WORK="${1:-/tmp/stroopwafelcast-app-test}"
PORT=5197
RADIO_PORT=5198
FF="$SERVER/.tools/ffmpeg/ffmpeg"
[ -x "$FF" ] || { echo "No ffmpeg: run $SERVER/scripts/get-ffmpeg.sh" >&2; exit 1; }

M="$WORK/media"
clip() { # clip <output> <seconds> [ffmpeg output args...]: a test picture with a tone
  local out="$1" seconds="$2"; shift 2
  [ -f "$out" ] && return
  mkdir -p "$(dirname "$out")"
  "$FF" -nostdin -v error -y -f lavfi -i "testsrc2=size=1280x720:rate=24:duration=$seconds" \
    -f lavfi -i "sine=frequency=440:duration=$seconds" "$@" "$out"
}
clip "$M/Films/Velmora Drift (2019)/Velmora Drift (2019).mp4" 120 -c:v libx264 -preset veryfast -c:a aac -ac 2 -g 48
clip "$M/Films/Quillbrook Signal (2021)/Quillbrook Signal (2021).mkv" 120 \
  -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -c:a ac3 -ac 6 -g 48
if [ ! -f "$M/Films/Quillbrook Signal (2021)/Quillbrook Signal (2021).en.srt" ]; then
  for i in $(seq 0 19); do
    printf '%d\n00:%02d:%02d,000 --> 00:%02d:%02d,500\nLine %d of the test subtitles\n\n' \
      $((i + 1)) $((i * 6 / 60)) $((i * 6 % 60)) $((i * 6 / 60)) $((i * 6 % 60 + 4)) $((i + 1))
  done > "$M/Films/Quillbrook Signal (2021)/Quillbrook Signal (2021).en.srt"
fi
clip "$M/Films/Tarnwick Ferry (2015)/Tarnwick Ferry (2015).mkv" 60 \
  -vf "interlace" -c:v libx264 -preset veryfast -flags +ildct+ilme -c:a aac -ac 2
# Episodes: an intro and end credits as chapters, two audio tracks and embedded text subtitles.
cat > "$WORK/chapters.txt" <<'META'
;FFMETADATA1
[CHAPTER]
TIMEBASE=1/1000
START=0
END=10000
title=Cold open
[CHAPTER]
TIMEBASE=1/1000
START=10000
END=40000
title=Intro
[CHAPTER]
TIMEBASE=1/1000
START=40000
END=160000
title=Story
[CHAPTER]
TIMEBASE=1/1000
START=160000
END=180000
title=Credits
META
for i in $(seq 0 29); do
  printf '%d\n00:%02d:%02d,000 --> 00:%02d:%02d,000\nEpisode line %d\n\n' \
    $((i + 1)) $((i * 6 / 60)) $((i * 6 % 60)) $((i * 6 / 60)) $((i * 6 % 60 + 4)) $((i + 1))
done > "$WORK/episode.srt"
for e in 1 2 3; do
  out="$M/Series/The Pellow Orchard/Season 01/The Pellow Orchard - S01E0$e.mkv"
  [ -f "$out" ] && continue
  mkdir -p "$(dirname "$out")"
  "$FF" -nostdin -v error -y -f lavfi -i "testsrc2=size=1280x720:rate=24:duration=180" \
    -f lavfi -i "sine=frequency=440:duration=180" -f lavfi -i "sine=frequency=660:duration=180" \
    -i "$WORK/episode.srt" -i "$WORK/chapters.txt" \
    -map 0:v -map 1:a -map 2:a -map 3:s -map_chapters 4 \
    -c:v libx264 -preset veryfast -g 48 -c:a aac -ac 2 -c:s srt \
    -metadata:s:a:0 language=eng -metadata:s:a:1 language=nld -metadata:s:s:0 language=eng "$out"
done

# Music: two albums with covers, a single, and a WMA file, which the server converts for phones.
song() { # song <output> <seconds> <tone in Hz> [ffmpeg output args...]
  local out="$1" seconds="$2" hz="$3"; shift 3
  [ -f "$out" ] && return
  mkdir -p "$(dirname "$out")"
  "$FF" -nostdin -v error -y -f lavfi -i "sine=frequency=$hz:duration=$seconds" -ac 2 "$@" "$out"
}
album() { # album <artist> <title> <year> <cover colour> <songs...>
  local artist="$1" title="$2" year="$3" colour="$4" n=0; shift 4
  for name in "$@"; do
    n=$((n + 1))
    song "$M/Music/$artist/$title/0$n $name.mp3" $((20 + n * 5)) $((260 + n * 60)) -c:a libmp3lame -b:a 128k -id3v2_version 3 \
      -metadata title="$name" -metadata artist="$artist" -metadata album="$title" -metadata track=$n -metadata date="$year"
  done
  [ -f "$M/Music/$artist/$title/cover.jpg" ] || "$FF" -nostdin -v error -y -f lavfi \
    -i "gradients=size=600x600:c0=$colour:c1=black:duration=1" -frames:v 1 "$M/Music/$artist/$title/cover.jpg"
}
album "Oda Fenwick" "Paper Lanterns" 2018 0xdc9230 "Kindling" "Paper Lanterns" "Low Tide Letters" "The Long Orchard"
album "The Mossgate Four" "Slow Harbour" 2022 0x2f7bd9 "Anchor Row" "Slow Harbour" "Gull Street"
song "$M/Music/Oda Fenwick/Oda Fenwick - Winter Ferry.mp3" 30 520 -c:a libmp3lame -b:a 128k \
  -metadata title="Winter Ferry" -metadata artist="Oda Fenwick" -metadata date=2020
song "$M/Music/Tobin Hale/Tobin Hale - Nine Past Nine.wma" 25 600 -c:a wmav2 -b:a 128k \
  -metadata title="Nine Past Nine" -metadata artist="Tobin Hale"

mkdir -p "$WORK/data" "$WORK/sticks"
echo '{"devices":[]}' > "$WORK/sticks/none.json"
mkdir -p "$WORK/tuner"
[ -f "$WORK/tuner/tuners.json" ] || node "$SERVER/web/e2e/make-dvb.mjs" "$FF" "$WORK/tuner"
node "$(dirname "$0")/make-guide.mjs" "$WORK/guide.xml"

(cd "$SERVER" && MSBUILDDISABLENODEREUSE=1 dotnet build src/StroopwafelCast.Api -v q -nologo > "$WORK/build.log" 2>&1) \
  || { echo "The API didn't build: $WORK/build.log" >&2; exit 1; }

env ASPNETCORE_ENVIRONMENT=Development STROOPWAFELCAST_DATA_DIR="$WORK/data" StroopwafelCast__FfmpegDir="$SERVER/.tools/ffmpeg" \
  StroopwafelCast__LiveTv__Tuners__Simulate="$WORK/tuner/tuners.json" \
  StroopwafelCast__Radio__Tuners__Simulate="$WORK/sticks/none.json" \
  StroopwafelCast__Tmdb__BaseUrl=http://127.0.0.1:9/3/ StroopwafelCast__Tmdb__ImageBaseUrl=http://127.0.0.1:9/t/p/ \
  StroopwafelCast__MusicInfo__Enabled=false StroopwafelCast__Discovery__Enabled=false \
  dotnet run --project "$SERVER/src/StroopwafelCast.Api" --no-build --no-launch-profile --urls "http://localhost:$PORT" \
  > "$WORK/api.log" 2>&1 &
API=$!
node "$(dirname "$0")/make-radio.mjs" "$FF" "$RADIO_PORT" > "$WORK/radio.log" 2>&1 &
RADIO=$!
trap 'kill $API $RADIO 2>/dev/null' EXIT
for _ in $(seq 1 120); do curl -sf "http://localhost:$PORT/api/health" >/dev/null && break; sleep 1; done

JAR="$WORK/cookies"
api() { curl -sf -b "$JAR" -c "$JAR" -H 'X-StroopwafelCast-Request: 1' -H 'Content-Type: application/json' "$@"; }
URL="http://localhost:$PORT/api"
# First run: the administrator, a user to sign in with, the three libraries, live TV and radio.
if [ "$(curl -sf "$URL/setup/status" | grep -o '"isSetupComplete":[a-z]*')" = '"isSetupComplete":false' ]; then
  api -d '{"username":"admin","password":"admin-password-test"}' "$URL/setup" >/dev/null
  api -d '{"username":"tester","password":"tester-password","isAdmin":false}' "$URL/users" >/dev/null
  for lib in "Films:Movies:$M/Films" "Series:Shows:$M/Series" "Music:Music:$M/Music"; do
    IFS=: read -r name type path <<< "$lib"
    api -d "{\"name\":\"$name\",\"type\":\"$type\",\"paths\":[\"$path\"],\"fetchFromInternet\":false}" "$URL/libraries" >/dev/null
  done
  # The simulated stick: adding it scans, then every channel found is added.
  id_of() { grep -o '"id":"[^"]*"' | head -1 | cut -d'"' -f4; }
  TUNER=$(api -d '{"name":"Antenna","deviceKey":"sim:e2e"}' "$URL/livetv/tuners" | id_of)
  for _ in $(seq 1 60); do
    SCAN=$(api "$URL/livetv/tuners/$TUNER/scan" || true)
    case "$SCAN" in *'"scanning":false'*) break ;; esac
    sleep 0.5
  done
  KEYS=$(grep -o '"key":"[^"]*"' <<< "$SCAN" | cut -d: -f2- | paste -sd,)
  api -d "{\"channels\":[$KEYS]}" "$URL/livetv/tuners/$TUNER/scan/add" >/dev/null
  # The guide, on each channel by its name.
  GUIDE=$(api -d "{\"name\":\"Guide\",\"location\":\"$WORK/guide.xml\",\"refreshHours\":null,\"sortOrder\":null}" "$URL/livetv/guides" | id_of)
  api "$URL/livetv/channels" | grep -o '"id":"[^"]*","number":"[^"]*","name":"[^"]*"' | while IFS='"' read -r _ _ _ channel _ _ _ _ _ _ _ name _; do
    api -X PUT -d "{\"hidden\":null,\"guide\":{\"mode\":\"Manual\",\"sourceId\":\"$GUIDE\",\"xmltvId\":\"${name,,}.test\"}}" "$URL/livetv/channels/$channel" >/dev/null
  done
  api -d "{\"name\":\"Radio\",\"location\":\"http://127.0.0.1:$RADIO_PORT/stations.m3u\",\"purpose\":\"Radio\"}" "$URL/livetv/playlists" >/dev/null
else
  # The guide is around now again.
  api -d '{"username":"admin","password":"admin-password-test"}' "$URL/auth/login" >/dev/null
  GUIDE=$(api "$URL/livetv/sources" | sed 's/.*"guides"://' | grep -o '"id":"[^"]*","name":"Guide"' | cut -d'"' -f4)
  api -X POST "$URL/livetv/guides/$GUIDE/refresh" >/dev/null
fi
echo "Server on http://localhost:$PORT (emulator: http://10.0.2.2:$PORT). Log: $WORK/api.log"
wait $API
