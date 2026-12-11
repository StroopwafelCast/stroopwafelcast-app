import { PixelRatio } from 'react-native';

import { type ImageRef, serverHeaders, serverUrl } from '@/api/client';

/** Width buckets the server renders (its ImageStore.Buckets). */
const BUCKETS = [160, 240, 342, 500, 780, 1280, 1920];

/** The server's bucket for a width in pixels: the first at least as wide, or the widest. */
export function widthBucket(pixels: number): number {
  return BUCKETS.find((b) => b >= pixels) ?? BUCKETS[BUCKETS.length - 1];
}

/** The path of an image at (at least) the given width in pixels. The hash in it makes it cacheable for good. */
export function imagePath(image: ImageRef, pixels: number): string {
  return `/api/images/${image.id}/${image.hash}?w=${widthBucket(pixels)}`;
}

/** An expo-image source for an image shown `width` points wide on this screen, with the token. */
export function imageSource(image: ImageRef, width: number) {
  return {
    uri: serverUrl(imagePath(image, PixelRatio.getPixelSizeForLayoutSize(width))),
    headers: serverHeaders(),
    // The path is the image's version, so cache by it rather than by the server's address.
    cacheKey: imagePath(image, PixelRatio.getPixelSizeForLayoutSize(width)),
  };
}
