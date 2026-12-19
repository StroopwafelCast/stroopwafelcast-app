import { codeFromScan, deviceIcon, formatCode, normalizeCode, typeCode } from '../sign-in-code';

it('takes a code typed any way', () => {
  expect(normalizeCode('k7m-4qx')).toBe('K7M4QX');
  expect(normalizeCode(' K7M 4QX ')).toBe('K7M4QX');
});

it('refuses what cannot be a code', () => {
  expect(normalizeCode('K7M4Q')).toBeNull();
  expect(normalizeCode('K7M4QXZ')).toBeNull();
  expect(normalizeCode('K0M4QX')).toBeNull(); // no 0, O, 1, I or L
  expect(normalizeCode('KLM4QX')).toBeNull();
  expect(normalizeCode('')).toBeNull();
});

it('shows a code in two halves', () => {
  expect(formatCode('K7M4QX')).toBe('K7M-4QX');
  expect(formatCode('K7M')).toBe('K7M');
});

it('reads the code from a device’s QR', () => {
  expect(codeFromScan('http://media.test:8096/link?code=K7M4QX')).toBe('K7M4QX');
  expect(codeFromScan('https://media.test/link/?code=k7m4qx')).toBe('K7M4QX');
  expect(codeFromScan('http://192.0.2.7/link?from=tv&code=K7M-4QX#x')).toBe('K7M4QX');
  expect(codeFromScan('https://media.test/base/link?code=K7M4QX')).toBe('K7M4QX');
  expect(codeFromScan('stroopwafelcast://link?code=K7M4QX')).toBe('K7M4QX');
});

it('ignores other QRs', () => {
  expect(codeFromScan('K7M4QX')).toBeNull();
  expect(codeFromScan('https://media.test/sublink?code=K7M4QX')).toBeNull();
  expect(codeFromScan('https://media.test/link?code=nope')).toBeNull();
  expect(codeFromScan('https://media.test/link?xcode=K7M4QX')).toBeNull();
  expect(codeFromScan('https://media.test/link?code=%E0%A4%A')).toBeNull();
  expect(codeFromScan('WIFI:S:example;T:WPA;P:secret;;')).toBeNull();
});

it('puts the dash in while typing', () => {
  const type = (text: string) => [...text].reduce((field, c) => typeCode(field + c, field), '');
  expect(type('k7m')).toBe('K7M-');
  expect(type('k7m4qx')).toBe('K7M-4QX');
  expect(type('k7m-4qx')).toBe('K7M-4QX');
  expect(type('k7m4qxab')).toBe('K7M-4QX'); // full
  expect(typeCode('K7M-', 'K7M-4')).toBe('K7M');
  expect(typeCode('K7', 'K7M')).toBe('K7');
  expect(typeCode('k7m 4qx', '')).toBe('K7M-4QX'); // pasted
});

it('has a picture for a kind of device it does not know', () => {
  expect(deviceIcon('Xbox')).toBe('logo-xbox');
  expect(deviceIcon('Fridge')).toBe('globe-outline');
  expect(deviceIcon(undefined)).toBe('globe-outline');
});
