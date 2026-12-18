#!/usr/bin/env bash
# A StroopwafelCast server for trying the app: the server repo's API (built from ../stroopwafelcast, or $SERVER) on a scratch
# data folder with generated media under invented names, on http://localhost:5197 (the emulator: http://10.0.2.2:5197).
# TMDB, the TV stick, the RTL-SDR and discovery are off. Sign in with tester / tester-password.
# Usage: scripts/test-server.sh [work folder, default /tmp/stroopwafelcast-app-test]. Stop it with Ctrl+C.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERVER="$(cd "${SERVER:-$ROOT/../stroopwafelcast}" && pwd)"
WORK="${1:-/tmp/stroopwafelcast-app-test}"
PORT=5197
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

mkdir -p "$WORK/data" "$WORK/sticks"
echo '{"devices":[]}' > "$WORK/sticks/none.json"

(cd "$SERVER" && MSBUILDDISABLENODEREUSE=1 dotnet build src/StroopwafelCast.Api -v q -nologo > "$WORK/build.log" 2>&1) \
  || { echo "The API didn't build: $WORK/build.log" >&2; exit 1; }

env ASPNETCORE_ENVIRONMENT=Development STROOPWAFELCAST_DATA_DIR="$WORK/data" StroopwafelCast__FfmpegDir="$SERVER/.tools/ffmpeg" \
  StroopwafelCast__LiveTv__Tuners__Simulate="$WORK/sticks/none.json" \
  StroopwafelCast__Radio__Tuners__Simulate="$WORK/sticks/none.json" \
  StroopwafelCast__Tmdb__BaseUrl=http://127.0.0.1:9/3/ StroopwafelCast__Tmdb__ImageBaseUrl=http://127.0.0.1:9/t/p/ \
  StroopwafelCast__MusicInfo__Enabled=false StroopwafelCast__Discovery__Enabled=false \
  dotnet run --project "$SERVER/src/StroopwafelCast.Api" --no-build --no-launch-profile --urls "http://localhost:$PORT" \
  > "$WORK/api.log" 2>&1 &
API=$!
trap 'kill $API 2>/dev/null' EXIT
for _ in $(seq 1 120); do curl -sf "http://localhost:$PORT/api/health" >/dev/null && break; sleep 1; done

# First run: the administrator, a user to sign in with, and the two libraries.
if [ "$(curl -sf "http://localhost:$PORT/api/setup/status" | grep -o '"isSetupComplete":[a-z]*')" = '"isSetupComplete":false' ]; then
  JAR="$WORK/cookies"
  curl -sf -c "$JAR" -H 'X-StroopwafelCast-Request: 1' -H 'Content-Type: application/json' \
    -d '{"username":"admin","password":"admin-password-test"}' "http://localhost:$PORT/api/setup" >/dev/null
  curl -sf -b "$JAR" -H 'X-StroopwafelCast-Request: 1' -H 'Content-Type: application/json' \
    -d '{"username":"tester","password":"tester-password","isAdmin":false}' "http://localhost:$PORT/api/users" >/dev/null
  for lib in "Films:Movies:$M/Films" "Series:Shows:$M/Series"; do
    IFS=: read -r name type path <<< "$lib"
    curl -sf -b "$JAR" -H 'X-StroopwafelCast-Request: 1' -H 'Content-Type: application/json' \
      -d "{\"name\":\"$name\",\"type\":\"$type\",\"paths\":[\"$path\"],\"fetchFromInternet\":false}" \
      "http://localhost:$PORT/api/libraries" >/dev/null
  done
fi
echo "Server on http://localhost:$PORT (emulator: http://10.0.2.2:$PORT). Log: $WORK/api.log"
wait $API
