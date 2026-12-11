import { imagePath, userImagePath, widthBucket } from '../images';

describe('widthBucket', () => {
  it.each([
    [1, 160],
    [160, 160],
    [161, 240],
    [700, 780],
    [1920, 1920],
    [4000, 1920],
  ])('%i px → %i', (pixels, bucket) => expect(widthBucket(pixels)).toBe(bucket));
});

it('puts the hash and the bucket in the path', () => {
  expect(imagePath({ id: '0193a5b2-7c4d-7e8f-9a0b-1c2d3e4f5a6b', hash: 'a1b2c3' }, 300)).toBe(
    '/api/images/0193a5b2-7c4d-7e8f-9a0b-1c2d3e4f5a6b/a1b2c3?w=342',
  );
});

describe('userImagePath', () => {
  it('is versioned by the picture’s hash', () =>
    expect(userImagePath({ id: 'u-7', imageHash: 'h3' })).toBe('/api/users/u-7/image?v=h3'));
  it('is null without a picture', () => expect(userImagePath({ id: 'u-7', imageHash: null })).toBeNull());
});
