// Android: expo-audio (58 and 59) leaves out the headers of a playlist's songs, so the server refuses each one without the
// sign-in token. This makes its playlist send them, as its single player does. It runs after npm install, and package.json
// has the module built from source (expo.autolinking.android.buildFromSource). When an update changes the code, this fails:
// look if expo-audio sends the headers itself now, and remove this script, or change it.
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../node_modules/expo-audio/android/src/main/java/expo/modules/audio/AudioModule.kt', import.meta.url);
const MARK = 'playlistHeaders';

const changes = [
  [
    'import androidx.media3.datasource.DefaultDataSource\n',
    'import androidx.media3.datasource.DefaultDataSource\nimport androidx.media3.datasource.ResolvingDataSource\n',
  ],
  [
    `        runOnMain {
          val playlist = AudioPlaylist(
            context,
            appContext,
            sources,
            updateInterval,
            DefaultDataSource.Factory(context)
          )`,
    `        runOnMain {
          val playlistHeaders = java.util.concurrent.ConcurrentHashMap<String, Map<String, String>>()
          val playlist = AudioPlaylist(
            context,
            appContext,
            sources,
            updateInterval,
            ResolvingDataSource.Factory(DefaultDataSource.Factory(context, httpDataSourceFactory(null))) { spec ->
              playlistHeaders[spec.uri.toString()]?.let { spec.withAdditionalHeaders(it) } ?: spec
            }
          )`,
  ],
  [
    `              val uri = uriString.toUri()
              when {
                isRawResource(uri) -> {
                  val file = getResourceName(uri, uriString)
                  MediaItem.fromUri`,
    `              val uri = uriString.toUri()
              source.headers?.let { playlistHeaders[uri.toString()] = it }
              when {
                isRawResource(uri) -> {
                  val file = getResourceName(uri, uriString)
                  MediaItem.fromUri`,
  ],
];

let code = readFileSync(file, 'utf8');
if (!code.includes(MARK)) {
  for (const [from, to] of changes) {
    if (code.split(from).length !== 2) throw new Error(`expo-audio has changed: see scripts/patch-expo-audio.mjs\n${from}`);
    code = code.replace(from, () => to);
  }
  writeFileSync(file, code);
}
