import { render } from 'solid-js/web';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, expect, it, vi } from 'vitest';
import { FlowerMarkdownBlock } from '../../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';
import { createTestI18nHelpers } from '../i18n/locales/testDictionaries';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { createFlowerServiceLink } from './flowerServiceLink';
import type { FlowerSurfaceAdapter } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { writeTextToClipboard } from '../../../../../flower_ui/src/clipboard';

declare module 'vitest/browser' {
  interface BrowserCommands { verifyFlowerServicePopup(): Promise<{ content: string; directRequests: number }> }
}
vi.mock('../services/sessionHTTP', () => ({ fetchSessionJSON: vi.fn() }));
vi.mock('../../../../../flower_ui/src/clipboard', () => ({ writeTextToClipboard: vi.fn(async () => {}) }));
vi.mock('../services/controlplaneApi', () => ({ getLocalRuntime: async () => ({ mode: 'local' }), getEnvPublicIDFromSession: vi.fn(), mintEnvEntryTicketForApp: vi.fn() }));
const url = 'http://127.0.0.1:8000/docs?view=one#intro';
const i18n = createTestI18nHelpers('en-US');
const mount = (messageLink: NonNullable<FlowerSurfaceAdapter['messageLink']>) => {
  const host = document.createElement('div');
  document.body.append(host);
  const dispose = render(() => <FlowerMarkdownBlock content={`[Service preview](${url})`} messageLink={messageLink} copyCodeLabel="Copy" codeCopiedLabel="Copied" />, host);
  return () => { dispose(); host.remove(); };
};
afterEach(() => vi.restoreAllMocks());

it('shows the environment response in a real popup without requesting workstation localhost', async () => {
  const dispose = mount(createFlowerServiceLink(i18n, () => 'test', () => 1, () => true));
  vi.mocked(fetchSessionJSON).mockResolvedValueOnce({ forward: { forward_id: 'flower-link-test', target_url: new URL(url).origin }, app_path: '/docs?view=one#intro', ephemeral: true }).mockResolvedValueOnce({});
  try {
    expect(await commands.verifyFlowerServicePopup()).toEqual({ content: 'Flower environment', directRequests: 0 });
    expect(fetchSessionJSON).toHaveBeenCalledWith('/_redeven_proxy/api/forward-sessions', { method: 'POST', body: JSON.stringify({ target: url }) });
  } finally { dispose(); }
});

it('keeps keyboard, middle-click and context-menu opening on the host action', async () => {
  const open = vi.fn(async () => {});
  const dispose = mount({ ...createFlowerServiceLink(i18n, () => 'test', () => 1, () => true), open });
  try {
    const link = page.getByRole('link', { name: 'Service preview' });
    (link.element() as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    await link.click({ button: 'middle' });
    await link.click({ button: 'right' });
    await expect.element(page.getByRole('menuitem', { name: 'Copy link' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Open in this environment’s Web Services' }).click();
    await link.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Copy link' }).click();
    expect(writeTextToClipboard).toHaveBeenCalledWith(url);
    expect(open.mock.calls).toEqual([[url], [url], [url]]);
  } finally { dispose(); }
});
