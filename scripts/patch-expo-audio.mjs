// Two bugs of expo-audio's playlist on Android (in 58 and 59), which this mends after npm install. package.json has the
// module built from source for it (expo.autolinking.android.buildFromSource). When an update changes the code, this fails:
// look if expo-audio does it right now, and remove this script, or change it.
// 1. It leaves out the headers of a playlist's songs, so the server refuses each one without the sign-in token.
// 2. The lock screen's session doesn't hear that the playlist changed: Kotlin's `by` skips Java's default methods, and
//    Player.Listener has only those. The app crashed ("Invalid PlayerInfo update") at a song added while another played.
import { readFileSync, writeFileSync } from 'node:fs';

const SOURCE = '../node_modules/expo-audio/android/src/main/java/expo/modules/audio/';

const headers = [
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

// What a session's own listener does something with (media3 1.9's MediaSessionImpl), and what it may later.
const callbacks = [
  ['onTimelineChanged', 'timeline: androidx.media3.common.Timeline, reason: Int'],
  ['onMediaItemTransition', 'mediaItem: androidx.media3.common.MediaItem?, reason: Int'],
  ['onTracksChanged', 'tracks: androidx.media3.common.Tracks'],
  ['onPlaylistMetadataChanged', 'mediaMetadata: MediaMetadata'],
  ['onIsLoadingChanged', 'isLoading: Boolean'],
  ['onAvailableCommandsChanged', 'availableCommands: Player.Commands'],
  ['onTrackSelectionParametersChanged', 'parameters: androidx.media3.common.TrackSelectionParameters'],
  ['onPlaybackStateChanged', 'playbackState: Int'],
  ['onPlayWhenReadyChanged', 'playWhenReady: Boolean, reason: Int'],
  ['onPlaybackSuppressionReasonChanged', 'playbackSuppressionReason: Int'],
  ['onIsPlayingChanged', 'isPlaying: Boolean'],
  ['onRepeatModeChanged', 'repeatMode: Int'],
  ['onShuffleModeEnabledChanged', 'shuffleModeEnabled: Boolean'],
  ['onPlayerError', 'error: androidx.media3.common.PlaybackException'],
  ['onPlayerErrorChanged', 'error: androidx.media3.common.PlaybackException?'],
  ['onPositionDiscontinuity', 'oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int'],
  ['onPlaybackParametersChanged', 'playbackParameters: androidx.media3.common.PlaybackParameters'],
  ['onSeekBackIncrementChanged', 'seekBackIncrementMs: Long'],
  ['onSeekForwardIncrementChanged', 'seekForwardIncrementMs: Long'],
  ['onMaxSeekToPreviousPositionChanged', 'maxSeekToPreviousPositionMs: Long'],
  ['onAudioAttributesChanged', 'audioAttributes: androidx.media3.common.AudioAttributes'],
  ['onVolumeChanged', 'volume: Float'],
  ['onDeviceInfoChanged', 'deviceInfo: androidx.media3.common.DeviceInfo'],
  ['onDeviceVolumeChanged', 'volume: Int, muted: Boolean'],
];
const forwards = callbacks.map(([name, parameters]) => {
  const names = parameters.split(', ').map((p) => p.split(':')[0]);
  return `    override fun ${name}(${parameters}) = listener.${name}(${names.join(', ')})\n`;
});

const session = [
  [
    `  ) : Player.Listener by listener {
`,
    `  ) : Player.Listener {
${forwards.join('')}
`,
  ],
];

for (const [name, mark, changes] of [
  ['AudioModule.kt', 'playlistHeaders', headers],
  ['service/MetadataInjectingPlayer.kt', 'onTimelineChanged', session],
]) {
  const file = new URL(SOURCE + name, import.meta.url);
  let code = readFileSync(file, 'utf8');
  if (code.includes(mark)) continue;
  for (const [from, to] of changes) {
    if (code.split(from).length !== 2) throw new Error(`expo-audio has changed: see scripts/patch-expo-audio.mjs\n${from}`);
    code = code.replace(from, () => to);
  }
  writeFileSync(file, code);
}
