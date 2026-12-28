/** The song's file, as the server describes it: the container is the file's extension. */
type SongFile = { container?: string | null; codec?: string | null };

/** What each phone's own player opens. PCM in a WAV file has a codec name for every sample format. */
const PLAYS: Record<string, RegExp> = {
  android: /^(mp3|aac|flac|vorbis|opus|pcm_.*)$/,
  ios: /^(mp3|aac|alac|flac|pcm_.*)$/,
};
const CONTAINERS: Record<string, RegExp> = {
  android: /^(mp3|flac|m4a|mp4|mov|m4b|aac|adts|ogg|oga|opus|wav)$/,
  ios: /^(mp3|flac|m4a|mp4|mov|m4b|aac|adts|wav|aif|aiff)$/,
};

/**
 * Whether the server has to convert a song for this phone (`?convert=true`: AAC). Decided before it plays, because the
 * iPhone's queue doesn't say that a song failed. A file the server knows nothing about is tried as it is.
 */
export function needsConversion(song: SongFile, os: string): boolean {
  const codec = song.codec?.toLowerCase();
  const container = song.container?.toLowerCase();
  if (codec && PLAYS[os] && !PLAYS[os].test(codec)) return true;
  return !!container && !!CONTAINERS[os] && !CONTAINERS[os].test(container);
}
