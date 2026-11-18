import '../index.css';
import './flower-feature.css';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { page, userEvent } from 'vitest/browser';
import { expect, it, vi } from 'vitest';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { FlowerGlobalRules } from '../../../../flower_ui/src/settings/FlowerGlobalRules';

it('retains drafts across conflicts and saves only an explicit scoped edit', async () => {
  await page.viewport(390, 844);
  const [editable, setEditable] = createSignal(true);
  let current = {text: 'Initial', revision: 'a'};
  const store = {load: async () => current, save: vi.fn(async (document: typeof current) => {
    if (document.revision !== current.revision) throw new Error('Changed elsewhere');
    return current = {text: document.text, revision: 'c'};
  })};
  const host = document.body.appendChild(document.createElement('div'));
  const dispose = render(() => <FloeProvider><FlowerGlobalRules store={store} editable={editable()} copy={DEFAULT_FLOWER_SURFACE_COPY.settings} /></FloeProvider>,host);
  try {
    const editor = page.getByRole('textbox');
    await expect.element(editor).toHaveValue('Initial');
    expect(store.save).not.toHaveBeenCalled();
    await userEvent.fill(editor, 'My draft'); current = {text: 'Another window', revision: 'b'};
    await userEvent.keyboard('{Control>}s{/Control}');
    await expect.element(page.getByRole('alert')).toHaveTextContent('Changed elsewhere');
    await userEvent.click(page.getByRole('button', {name: 'Load current version'}));
    await expect.element(editor).toHaveValue('My draft');
    await expect.element(page.getByText('Another window', {exact:true})).toBeVisible();
    await userEvent.click(page.getByRole('button', {name: 'Save',exact:true}));
    await expect.poll(() => current.text).toBe('My draft');
    await userEvent.fill(editor, 'discard this'); await userEvent.click(page.getByRole('button',{name:'Discard changes'}));
    await expect.element(editor).toHaveValue('My draft');
    await userEvent.fill(editor,'');await userEvent.click(page.getByRole('button',{name:'Save',exact:true}));
    await expect.poll(() => current.text).toBe('');
    setEditable(false);await expect.element(editor).toHaveAttribute('readonly');
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
  } finally { dispose(); host.remove(); }
});
