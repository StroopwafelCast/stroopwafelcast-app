import {
  asDownloadQuality,
  defaultQuality,
  downloadChoices,
  estimatedBytes,
  formatBytes,
  nextCeiling,
  qualityLabel,
  sizeName,
} from '../download-quality';

const video = (width: number, height: number) =>
  ({ index: 0, codec: 'hevc', width, height, interlaced: false }) as unknown as NonNullable<Parameters<typeof downloadChoices>[0]['video']>;
const item = (width: number, height: number, canTranscode = true) => ({ video: video(width, height), canTranscode });

describe('the quality ceiling', () => {
  it('starts a bigger item on the ceiling, a smaller one on its original, and the next bigger one on the ceiling again', () => {
    const ceiling = '1080';
    expect(defaultQuality(ceiling, downloadChoices(item(3840, 2160)))).toBe('1080');
    expect(defaultQuality(ceiling, downloadChoices(item(1280, 720)))).toBe('original');
    expect(defaultQuality(ceiling, downloadChoices(item(1920, 1080)))).toBe('original'); // 1080p already
    expect(defaultQuality(ceiling, downloadChoices(item(2560, 1440)))).toBe('1080');
  });

  it('stays where it was when the start was taken, and moves when something else was picked', () => {
    // 4K film: 1080p picked over the original it started on.
    let ceiling = nextCeiling('original', '1080', defaultQuality('original', downloadChoices(item(3840, 2160))));
    expect(ceiling).toBe('1080');
    // A 720p film starts on its original; taking that keeps the ceiling.
    const small = defaultQuality(ceiling, downloadChoices(item(1280, 720)));
    ceiling = nextCeiling(ceiling, small, small);
    expect(ceiling).toBe('1080');
    // So the next 4K film starts on 1080p again.
    expect(defaultQuality(ceiling, downloadChoices(item(3840, 2160)))).toBe('1080');
    // Picking 480p there lowers it.
    expect(nextCeiling(ceiling, '480', '1080')).toBe('480');
  });

  it('keeps the original when that was picked', () => {
    expect(defaultQuality('original', downloadChoices(item(3840, 2160)))).toBe('original');
  });

  it('offers only the original without ffmpeg on the server', () => {
    expect(downloadChoices(item(3840, 2160, false))).toEqual(['original']);
    expect(defaultQuality('720', downloadChoices(item(3840, 2160, false)))).toBe('original');
  });

  it('offers the sizes below the original, largest first', () => {
    expect(downloadChoices(item(3840, 2160))).toEqual(['original', '1440', '1080', '720', '480']);
    expect(downloadChoices(item(1920, 800))).toEqual(['original', '720', '480']);
  });

  it('reads an unknown stored value as the original', () => {
    expect(asDownloadQuality('720')).toBe('720');
    expect(asDownloadQuality('2160')).toBe('original');
    expect(asDownloadQuality(null)).toBe('original');
  });
});

describe('labels and sizes', () => {
  it('names sizes as people do', () => {
    expect(sizeName(3840, 2160)).toBe('4K');
    expect(sizeName(3840, 1600)).toBe('4K');
    expect(sizeName(1920, 800)).toBe('1080p');
    expect(sizeName(1920, 1088)).toBe('1080p');
    expect(sizeName(720, 576)).toBe('576p');
    expect(sizeName(640, 480)).toBe('480p');
    expect(sizeName(null, 1080)).toBeNull();
    expect(qualityLabel('original', video(3840, 2160))).toBe('Original · 4K');
    expect(qualityLabel('720')).toBe('720p');
  });

  it('estimates at most the cap over the length', () => {
    // 2 hours at 10 Mbps plus 192 kbps of sound: about 9.2 GB.
    expect(formatBytes(estimatedBytes('1080', 7200)!)).toBe('9.2 GB');
    expect(estimatedBytes('original', 7200, 12_000_000_000)).toBe(12_000_000_000);
    expect(estimatedBytes('original', 7200)).toBeNull();
    expect(formatBytes(650_000_000)).toBe('650 MB');
    expect(formatBytes(23_400_000_000)).toBe('23 GB');
  });
});
