import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

/** A MIME type's decoders together: the largest size any takes, every profile (MediaCodecInfo's constants). */
export type VideoDecoder = { maxWidth: number; maxHeight: number; profiles: number[]; hardware: boolean };

export type MediaCapabilities = {
  /** By MIME type, such as video/hevc. */
  video: Record<string, VideoDecoder>;
  /** MIME types, such as audio/ac3. */
  audio: string[];
  /** The screen's HDR formats: hdr10, hlg, hdr10+, dolby-vision. */
  hdr: string[];
  /** The containers it plays as they are, where that isn't every one the app knows. */
  containers?: string[];
};

/**
 * What every iPhone the app runs on plays (AVPlayer): MP4 only, H.264 in 8 bits, HEVC in 8 or 10 bits, both up to 4K.
 * AV1 only decodes on the newest ones, so the server converts it. AVPlayer fits HDR to the screen itself.
 */
export const IPHONE: MediaCapabilities = {
  video: {
    'video/avc': { maxWidth: 4096, maxHeight: 2304, profiles: [], hardware: true },
    'video/hevc': { maxWidth: 4096, maxHeight: 2304, profiles: [0x1, 0x2], hardware: true },
  },
  audio: ['audio/mp4a-latm', 'audio/mpeg', 'audio/flac', 'audio/ac3', 'audio/eac3'],
  hdr: ['hdr10', 'hlg', 'dolby-vision'],
  containers: ['mp4', 'mov'],
};

const native = requireOptionalNativeModule<{ getCapabilities(): MediaCapabilities }>('MediaCaps');

let cached: MediaCapabilities | null = null;

/** What this phone decodes and shows; null where the module isn't built in. */
export function mediaCapabilities(): MediaCapabilities | null {
  if (Platform.OS === 'ios') return IPHONE;
  if (!native) return null;
  cached ??= native.getCapabilities();
  return cached;
}
