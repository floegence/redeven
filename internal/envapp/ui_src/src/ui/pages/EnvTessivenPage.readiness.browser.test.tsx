import '../../index.css';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { EnvContext, type EnvContextValue } from './EnvContext';
import EnvTessivenPage from './EnvTessivenPage';
import { bindSessionHTTP } from '../services/sessionHTTP';
import type { EnvResourceCacheAccess } from '../services/envResourceCache';

vi.mock('./EnvAIPage', () => ({ EnvAIPage: () => <div /> }));
let dispose: (() => void) | undefined;
let release: (() => void) | undefined;
const originalURL = location.href;
afterEach(() => { dispose?.(); release?.(); document.body.replaceChildren(); history.replaceState(null, '', originalURL); });

it('opens a deep link only after authenticated Environment access is ready', async () => {
  history.replaceState(null, '', '?surface=tessiven&canvas=qualification');
  const [phase, setPhase] = createSignal<EnvResourceCacheAccess['phase']>('pending');
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    if (phase() !== 'ready') throw new Error('session_http_unavailable');
    const pathname = new URL(String(input), location.href).pathname;
    const canvas = { id: 'qualification', title: 'Restored canvas', latest_version: 1 };
    const data = pathname.endsWith('/flower-threads') ? { threads: [] }
      : pathname.endsWith('/canvases') ? { canvases: [canvas] }
      : pathname.includes('/versions/') ? { number: 1, canvas_id: canvas.id, source: 'flower', document: { apiVersion: 'redeven.io/tessiven/v1.0.0', kind: 'ServiceCanvas', metadata: { title: canvas.title } } }
      : canvas;
    return new Response(JSON.stringify({ ok: true, data }), { headers: { 'Content-Type': 'application/json' } });
  });
  const events = vi.fn(async function* (_input, options) {
    await new Promise<void>(resolve => options?.signal?.addEventListener('abort', () => resolve(), { once: true }));
    yield* [];
  });
  release = bindSessionHTTP({ fetch, events });
  const host = document.createElement('div'); host.style.cssText = 'height:700px;width:1100px'; document.body.append(host);
  const env = { env: () => ({ permissions: { can_write: true } }), resourceCacheAccess: () => ({ phase: phase(), generation: 1 }) } as EnvContextValue;
  dispose = render(() => <FloeProvider config={{ storage: { enabled: false } }}><EnvContext.Provider value={env}><EnvTessivenPage visible /></EnvContext.Provider></FloeProvider>, host);
  await new Promise(resolve => setTimeout(resolve, 200));
  expect(fetch).not.toHaveBeenCalled(); expect(events).not.toHaveBeenCalled();
  setPhase('ready');
  await expect.element(page.getByRole('heading', { name: 'Restored canvas', exact: true })).toBeVisible();
  expect(events).toHaveBeenCalledOnce();
  expect(host.textContent).not.toContain('session_http_unavailable');
});
