import { render } from 'solid-js/web';
import { expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { FlowerModelFiles } from '../../../../flower_ui/src/settings/FlowerModelFiles';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import type { FlowerModelFileCommand } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';

it('reviews local files without applying, cancels and commits only the reviewed revision', async () => {
  const command = vi.fn(async (_input: FlowerModelFileCommand) => ({ revision: 'confirmed', changed: true, sources: 'configured', default: 'gateway/fast', providers: ['gateway'], selected: ['gateway/fast'], removed: ['old/slow'], endpoints: ['gateway: https://gateway.example/v1'] }));
  const host = document.createElement('div'); document.body.append(host);
  const stop = render(() => <FlowerModelFiles copy={DEFAULT_FLOWER_SURFACE_COPY.settings} command={command} />, host);
  try {
    const open = async () => {
      const input = host.querySelector('input')!;
      const transfer = new DataTransfer(); transfer.items.add(new File(['{"version":1}'], 'profile.json', { type: 'application/json' }));
      input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
      await expect.element(page.getByText('gateway: https://gateway.example/v1')).toBeVisible();
    };
    await open(); expect(command.mock.calls[0][0]).toMatchObject({ action: 'diff', mode: 'add' });
    await userEvent.click(page.getByRole('button', { name: DEFAULT_FLOWER_SURFACE_COPY.settings.files.cancel }));
    expect(command).toHaveBeenCalledTimes(1);
    await open(); await userEvent.selectOptions(page.getByRole('combobox'), 'replace');
    await expect.poll(() => command.mock.calls.at(-1)?.[0].mode).toBe('replace');
    await userEvent.click(page.getByRole('button', { name: 'Apply changes' }));
    expect(command.mock.calls.at(-1)?.[0]).toEqual({ action: 'apply', mode: 'replace', file: { version: 1 }, revision: 'confirmed' });
    await expect.element(page.getByRole('status')).toHaveTextContent('Configuration applied.');
  } finally { stop(); host.remove(); }
});
