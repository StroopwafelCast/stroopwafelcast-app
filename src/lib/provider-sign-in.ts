/**
 * Signing in through the server's sign-in provider, such as Authentik (the server's docs/sign-in-provider.md, "The
 * phone app"). The phone's browser signs in there, and opens this address of the app with what came of it.
 */
export const RETURN_ADDRESS = 'stroopwafelcast://sign-in';

export type ProviderReturn =
  | { kind: 'signed-in'; code: string }
  /** Nobody on the server is linked to this person: a password sign-in with the code links them. */
  | { kind: 'not-linked'; code: string; name: string }
  | { kind: 'problem'; text: string };

/** What the address the browser came back with says. */
export function readReturn(address: string, provider: string): ProviderReturn {
  const values: Record<string, string> = {};
  for (const part of (address.split('#')[0].split('?')[1] ?? '').split('&')) {
    const at = part.indexOf('=');
    if (at > 0) values[part.slice(0, at)] = decode(part.slice(at + 1));
  }
  const { code, provider: problem } = values;
  if (code && !problem) return { kind: 'signed-in', code };
  if (code && problem === 'not-linked') return { kind: 'not-linked', code, name: values.name ?? '' };
  return { kind: 'problem', text: problemText(problem, provider) };
}

function decode(value: string) {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return '';
  }
}

function problemText(problem: string | undefined, provider: string) {
  switch (problem) {
    case 'at-home':
      return 'Administrators can only sign in at home.';
    case 'denied':
      return `${provider} didn't allow it.`;
    case 'expired':
      return 'That took too long. Try again.';
    default:
      return `Signing in with ${provider} failed. An administrator finds the reason in the log.`;
  }
}
