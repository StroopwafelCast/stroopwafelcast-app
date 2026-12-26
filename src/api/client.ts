import Constants from 'expo-constants';
import * as Device from 'expo-device';
import createFetchClient from 'openapi-fetch';
import createClient from 'openapi-react-query';
import { Platform } from 'react-native';

import { session, signedOut } from '@/lib/session';
import type { components, paths } from './schema';

export type Schemas = components['schemas'];
export type Me = Schemas['MeResponse'];
export type Library = Schemas['LibraryResponse'];
export type LibraryType = Schemas['LibraryType'];
export type ItemSummary = Schemas['ItemSummary'];
export type ItemDetail = Schemas['ItemDetail'];
export type ItemKind = Schemas['ItemKind'];
export type ImageRef = Schemas['ImageRef'];
export type HomeResponse = Schemas['HomeResponse'];
export type PlaybackInfo = Schemas['PlaybackInfo'];
export type LiveChannel = Schemas['LiveChannel'];
export type ProgrammeSummary = Schemas['ProgrammeSummary'];
export type GuideProgramme = Schemas['GuideProgramme'];

/** How the server names this app in Administration's activity (its DeviceName): "StroopwafelCast app on Android". */
export const userAgent = `StroopwafelCastApp/${Constants.expoConfig?.version ?? '0'} (${
  Platform.OS === 'ios' ? `iPhone; iOS ${Device.osVersion}` : `Android ${Device.osVersion}; ${Device.modelName}`
})`;

/** The headers every request to the server carries, also the player's and the images'. */
export function serverHeaders(): Record<string, string> {
  const { token } = session();
  return {
    'User-Agent': userAgent,
    'X-StroopwafelCast-Request': '1',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** An absolute URL on the server in use, for a path such as /api/files/…/stream. */
export function serverUrl(path: string): string {
  const { server } = session();
  if (!server) throw new Error('No server');
  return server.url.replace(/\/$/, '') + path;
}

// openapi-fetch builds each request on this placeholder; serverFetch swaps in the server in use, so a change of
// server needs no new client.
const PLACEHOLDER = 'https://server.invalid';

async function serverFetch(request: Request): Promise<Response> {
  const path = request.url.slice(PLACEHOLDER.length);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const headers = new Headers(request.headers);
  for (const [name, value] of Object.entries(serverHeaders())) headers.set(name, value);
  const response = await fetch(serverUrl(path), {
    method: request.method,
    headers,
    body: hasBody ? await request.text() : undefined,
    signal: request.signal,
  });
  // A token that has ended (signed out elsewhere, a new password, 30 days unused): back to sign-in.
  if (response.status === 401 && !path.startsWith('/api/auth/token') && session().token) await signedOut();
  return response;
}

export const fetchClient = createFetchClient<paths>({ baseUrl: PLACEHOLDER, fetch: serverFetch });

/** Typed TanStack Query hooks: $api.useQuery('get', '/api/home') etc. */
export const $api = createClient(fetchClient);

/** Error thrown by queries and mutations, carrying the server's problem details when present. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: Schemas['HttpValidationProblemDetails'] | undefined;

  constructor(status: number, problem: Schemas['HttpValidationProblemDetails'] | undefined) {
    super(problem?.title ?? problem?.detail ?? `Request failed (${status})`);
    this.status = status;
    this.problem = problem;
  }
}

/** The password was right, and the account has two-factor authentication: the sign-in needs its code (or a right one). */
export const needsCode = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.problem?.type === 'urn:stroopwafelcast:two-factor-code';

export async function unwrap<T>(promise: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await promise;
  if (!response.ok) throw new ApiError(response.status, error as Schemas['HttpValidationProblemDetails'] | undefined);
  return data as T;
}
