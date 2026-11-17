// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { bindSessionHTTP } from '../services/sessionHTTP';
import { installAuthorArtifact, inspectAuthorCapabilities } from './pluginAuthorApi';
let release: (() => void) | undefined;
afterEach(() => release?.());
it('preserves the platform mutation outcome from its nested error envelope', async () => {
  const fetch = vi.fn(async () => Response.json({ ok: false, error: { code: 'PLUGIN_INSPECTION_EXPIRED', message: 'Expired', mutation_outcome: 'not_committed' } }, { status: 409 }));
  release = bindSessionHTTP({ fetch, events: async function* () {} });
  await expect(installAuthorArtifact('workspace', 'artifact', 'review', 'request', 1)).rejects.toMatchObject({ code: 'PLUGIN_INSPECTION_EXPIRED', mutationOutcome: 'not_committed' });
});
it('inspects only the selected preview with a cancellable authenticated read', async () => {
  const fetch = vi.fn(async () => Response.json({ data: { state: 'not_applied', scope: 'author_preview' } }));
  release = bindSessionHTTP({ fetch, events: async function* () {} });
  const controller = new AbortController();
  expect(await inspectAuthorCapabilities('author-1', controller.signal)).toMatchObject({ state: 'not_applied' });
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/_redevplugin/api/plugins/author/workspaces/author-1/capabilities', expect.objectContaining({ method: 'GET', signal: controller.signal }));
});
