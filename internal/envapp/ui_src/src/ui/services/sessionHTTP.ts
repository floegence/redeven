import type { ProxyRequestInit } from '@floegence/flowersec-core/proxy';
import { readApiJSONResponse } from './localApi';
import { createSignal } from 'solid-js';
import { createDirectoryFavoritesClient, type DirectoryFavoritesSnapshot } from '../../../../../flower_ui/src/filePicker/directoryFavorites';
const [directoryFavorites, setDirectoryFavorites] = createSignal<ReturnType<typeof createDirectoryFavoritesClient>>();
export function envDirectoryFavorites(errorMessage: () => string) { return directoryFavorites()?.view(errorMessage); }
import type { AcquisitionConnectionLifecycle, FetchServerSentEventsOptions, ServerSentEvent } from '@floegence/floe-webapp-boot';

// The Shell's connection lifecycle owns transport and cancellation. This binding
// only routes product requests to that lifecycle; it never opens or retries one.
// Explicit per-request host policy; the published proxy keeps byte/admission limits.
function sessionOwned<T extends RequestInit>(init: T): T & ProxyRequestInit { return { ...init, sessionBound: true }; }

type SessionHTTP = Pick<AcquisitionConnectionLifecycle, 'fetch' | 'events'>;
let current: SessionHTTP | undefined;

export function bindSessionHTTP(transport: SessionHTTP): () => void {
  directoryFavorites()?.dispose();
  let preferenceLink = '';
  let lastRequest = 0;
  let profileChangedAt = 0;
  const favorites = createDirectoryFavoritesClient(async (method, path, signal) => {
    const sequence = ++lastRequest;
    const response = await transport.fetch('/_redeven_proxy/api/fs/directory_favorites', {
      method, signal, ...(path === undefined ? {} : { headers: { 'Content-Type': 'application/json', ...(preferenceLink ? {'X-Redeven-Preference-Link':preferenceLink} : {}) }, body: JSON.stringify({ path }) }),
    });
    const snapshot = (await readApiJSONResponse<DirectoryFavoritesSnapshot>(response)).data;
    const profile = response.headers.get('X-Redeven-Preference-Link') ?? '';
    if (sequence < profileChangedAt && profile !== preferenceLink) throw new Error('Preference profile changed');
    if (profile !== preferenceLink) profileChangedAt = sequence;
    preferenceLink = profile;
    return {...snapshot, profile};
  });
  setDirectoryFavorites(favorites);
  current = transport;
  // Desktop uses this exact environment lifecycle for both local and E2EE requests.
  const entranceRequests = new Map<string, AbortController>();
  const releaseEntrance = typeof window === 'undefined' ? undefined : window.redevenDesktopShell?.onManagedEntranceRequest?.(async request => {
    if (request.cancel) { entranceRequests.get(request.request_id)?.abort(); return null; }
    const controller = new AbortController();
    entranceRequests.set(request.request_id, controller);
    try {
      const response = await transport.fetch(`/_redeven_proxy/api/managed-web-services/${encodeURIComponent(request.service_id)}/open-session`, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({request_id: `desktop-${request.request_id}`, refresh: request.refresh}),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(610000)]),
      });
      return (await readApiJSONResponse<unknown>(response)).data;
    } finally { entranceRequests.delete(request.request_id); }
  });
  return () => {
    favorites.dispose();
    if (directoryFavorites() === favorites) setDirectoryFavorites(undefined);
    releaseEntrance?.();
    for (const controller of entranceRequests.values()) controller.abort();
    entranceRequests.clear();
    if (current === transport) current = undefined;
  };
}

function sessionHTTP(): SessionHTTP {
  if (!current) throw Object.assign(new Error('Env session HTTP is unavailable'), { code: 'transport' });
  return current;
}

export async function fetchSessionHTTP(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return sessionHTTP().fetch(input, sessionOwned(init ?? {}));
}

export async function* readSessionEvents(
  input: RequestInfo | URL,
  options?: Omit<FetchServerSentEventsOptions, 'fetch'>,
): AsyncGenerator<ServerSentEvent> {
  yield* sessionHTTP().events(input, sessionOwned(options ?? {}));
}

export function isSessionEventAuthorizationError(error: unknown): boolean {
  const status = Number((error as { status?: unknown } | null)?.status);
  return status === 401 || status === 403 || status === 423;
}

export async function fetchSessionJSON<T>(input: RequestInfo | URL, init: RequestInit, parse?: (text: string) => unknown): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return (await readApiJSONResponse<T>(await fetchSessionHTTP(input, { ...init, headers }), parse)).data;
}
