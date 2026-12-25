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

/** A person's picture, versioned by its hash (so cached for good), as the web's userImageUrl; null without one. */
export function userImagePath(person: { id: string; imageHash?: string | null }): string | null {
  return person.imageHash ? `/api/users/${person.id}/image?v=${person.imageHash}` : null;
}

/** An expo-image source for a person's picture, with the token; null without one. */
export function userImageSource(person: { id: string; imageHash?: string | null }) {
  const path = userImagePath(person);
  return path ? { uri: serverUrl(path), headers: serverHeaders(), cacheKey: path } : null;
}

/** An expo-image source for a programme's picture from the guide, with the token. */
export function programmeSource(id: number, width: number) {
  const path = `/api/livetv/programmes/${id}/image?w=${widthBucket(PixelRatio.getPixelSizeForLayoutSize(width))}`;
  return { uri: serverUrl(path), headers: serverHeaders() };
}
