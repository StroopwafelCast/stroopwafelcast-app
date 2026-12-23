/**
 * Signing another device in with its code (the server's docs/sign-in-with-a-code.md): codes as typed, shown and scanned. Matches
 * the server's `SignInCodes` and the web's `lib/sign-in-code.ts`: 6 characters, no 0/O, 1/I/L.
 */
export const CODE_LENGTH = 6;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** "k7m-4qx" → "K7M4QX"; null when it can't be a code. */
export function normalizeCode(typed: string): string | null {
  const code = typed.replace(/[^0-9a-z]/gi, '').toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

/** "K7M4QX" → "K7M-4QX", as shown. */
export function formatCode(code: string): string {
  return code.length === CODE_LENGTH ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}

/**
 * The code field's text after a change: capitals, with the dash put in after the third character. `before` is the text
 * it had: with Backspace the dash goes too, or it would come back at once. A whole code takes no more characters.
 */
export function typeCode(typed: string, before: string): string {
  let code = typed.replace(/[^0-9a-z]/gi, '').toUpperCase();
  if (code.length > CODE_LENGTH) {
    if (before.replace('-', '').length === CODE_LENGTH) return before;
    code = code.slice(0, CODE_LENGTH);
  }
  const dash = typed.length < before.length ? code.length > 3 : code.length >= 3;
  return dash ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}

const DEVICE_ICONS = {
  Browser: 'globe-outline',
  Phone: 'phone-portrait-outline',
  Tablet: 'tablet-portrait-outline',
  Tv: 'tv-outline',
  Xbox: 'logo-xbox',
} as const;

/** The picture of a kind of device (the server's `DeviceKind`); one this app doesn't know gets the browser's. */
export function deviceIcon(kind: string | undefined) {
  return DEVICE_ICONS[kind as keyof typeof DEVICE_ICONS] ?? DEVICE_ICONS.Browser;
}

/**
 * The code in a scanned QR: the device's `{its address}/link?code=…`, or `stroopwafelcast://link?code=…`. The address
 * isn't compared with this app's server, since a device may reach the same server by another name; a code from another
 * server is simply not found there. Null for anything else.
 */
export function codeFromScan(data: string): string | null {
  const match = /^[a-z][a-z0-9+.-]*:\/\/(?:[^?#]*\/)?link\/?\?(?:[^#]*&)?code=([^&#]*)/i.exec(data.trim());
  if (!match) return null;
  try {
    return normalizeCode(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}
