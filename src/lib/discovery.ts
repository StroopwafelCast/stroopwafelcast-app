import type { Server } from './session';

/** Whether a version (0.9.9, 0.9.9-dev.4, 1.0.0) is at least `minimum`; its own builds of that version count. */
export function versionAtLeast(version: string, minimum: string): boolean {
  const parts = (v: string) => (v.match(/^(\d+)\.(\d+)\.(\d+)/)?.slice(1) ?? ['0', '0', '0']).map(Number);
  const [a, b] = [parts(version), parts(minimum)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

/** The image's port, which a scan tries and a typed address without a port tries first. */
export const DEFAULT_PORT = 8097;

/**
 * The addresses to try for what someone typed: http:// when there's no scheme, and for http without a port the image's
 * port first, then the address as it is. Only the scheme, host and port count. Empty when it isn't an address.
 */
export function candidateUrls(typed: string): string[] {
  // Parsed here rather than with URL: React Native's is a handful of regular expressions (no lower case, no IPv6).
  const text = typed.trim();
  const scheme = text.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1]?.toLowerCase();
  if (scheme && scheme !== 'http' && scheme !== 'https') return [];
  const rest = scheme ? text.slice(scheme.length + 3) : text;
  const match = rest.match(/^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::(\d{1,5}))?(?:[/?#].*)?$/i);
  if (!match) return [];
  const host = match[1].toLowerCase();
  const port = match[2];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) return [];
  if (scheme === 'https') return [`https://${host}${port ? `:${port}` : ''}`];
  if (port) return [`http://${host}:${port}`];
  return [`http://${host}:${DEFAULT_PORT}`, `http://${host}`];
}

/** Every other host of an IPv4 address's /24, nearest first; empty for anything else. */
export function subnetHosts(ip: string): string[] {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return [];
  const [a, b, c, own] = parts;
  const hosts: string[] = [];
  for (let d = 1; d < 255; d++) if (d !== own) hosts.push(`${a}.${b}.${c}.${d}`);
  return hosts.sort((x, y) => Math.abs(Number(x.split('.')[3]) - own) - Math.abs(Number(y.split('.')[3]) - own));
}

type Health = { status?: string; version?: string; id?: string; features?: unknown; minAppVersion?: unknown; name?: unknown; icon?: unknown };

/**
 * The server a health answer describes, or null when it isn't a StroopwafelCast server's. A server too old to list its
 * features gets `features: null` (see serverTooOld).
 */
export function serverFromHealth(url: string, health: Health): Server | null {
  if (health.status !== 'ok' || !health.version || !health.id) return null;
  return {
    id: health.id,
    url,
    version: health.version,
    features: Array.isArray(health.features) ? health.features.filter((f): f is string => typeof f === 'string') : null,
    minAppVersion: typeof health.minAppVersion === 'string' ? health.minAppVersion : null,
    name: typeof health.name === 'string' ? health.name.trim().slice(0, 40) || null : null,
    icon: typeof health.icon === 'string' && /^[0-9a-f]+$/.test(health.icon) ? health.icon : null,
  };
}

/**
 * Whether a server is older than the app supports: the app works with every server whose health lists its features
 * (0.9.9 on; the server's docs/api-conventions.md, "Apps and older servers").
 */
export function serverTooOld(server: Pick<Server, 'features'>): boolean {
  return server.features === null;
}

/** The server at this address, if a StroopwafelCast server answers /api/health there within the time. */
export async function checkServer(url: string, timeoutMs: number, signal?: AbortSignal): Promise<Server | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  try {
    const response = await fetch(`${url}/api/health`, { signal: controller.signal });
    if (!response.ok) return null;
    return serverFromHealth(url, (await response.json()) as Health);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** The first of the candidates for a typed address that answers (5 s each). */
export async function findTyped(typed: string): Promise<Server | null> {
  for (const url of candidateUrls(typed)) {
    const server = await checkServer(url, 5000);
    if (server) return server;
  }
  return null;
}

/**
 * Asks every host of the phone's /24 on the image's port, 48 at a time with 1.2 s each (the Xbox app's scan: the only
 * way that finds a server behind Docker's default network), calling onFound for each server as it answers.
 */
export async function scan(ownIp: string, onFound: (server: Server) => void, signal: AbortSignal) {
  const queue = subnetHosts(ownIp);
  const worker = async () => {
    for (let host = queue.shift(); host && !signal.aborted; host = queue.shift()) {
      const server = await checkServer(`http://${host}:${DEFAULT_PORT}`, 1200, signal);
      if (server && !signal.aborted) onFound(server);
    }
  };
  await Promise.all(Array.from({ length: 48 }, worker));
}
