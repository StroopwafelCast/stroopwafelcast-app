import { requireOptionalNativeModule } from 'expo-modules-core';

/** A MIME type's decoders together: the largest size any takes, every profile (MediaCodecInfo's constants). */
export type VideoDecoder = { maxWidth: number; maxHeight: number; profiles: number[]; hardware: boolean };

export type MediaCapabilities = {
  /** By MIME type, such as video/hevc. */
  video: Record<string, VideoDecoder>;
  /** MIME types, such as audio/ac3. */
  audio: string[];
  /** The screen's HDR formats: hdr10, hlg, hdr10+, dolby-vision. */
  hdr: string[];
};

const native = requireOptionalNativeModule<{ getCapabilities(): MediaCapabilities }>('MediaCaps');

let cached: MediaCapabilities | null = null;

/** What this phone decodes and shows; null where the module isn't built in (iOS for now). */
export function mediaCapabilities(): MediaCapabilities | null {
  if (!native) return null;
  cached ??= native.getCapabilities();
  return cached;
}
