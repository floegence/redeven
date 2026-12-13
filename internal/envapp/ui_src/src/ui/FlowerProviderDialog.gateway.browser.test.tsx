import desktopCSS from '../../../../../desktop/src/welcome/index.css?inline';
import envCSS from '../index.css?inline';
import flowerCSS from './flower-feature.css?inline';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { FlowerProviderDialog } from '../../../../flower_ui/src/settings/FlowerProviderDialog';
import { resolveFlowerProviderModels, serializeFlowerProvider } from '../../../../flower_ui/src/settings/modelSelection';
import type { FlowerProviderDraft, FlowerProviderModel } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';

const copy = DEFAULT_FLOWER_SURFACE_COPY.settings.dialog;
const catalog: FlowerProviderModel[] = [{ capability_source: 'openai_models', model_name: 'auto%2Fagent', wire_model_name: 'auto/agent', display_name: 'Gateway Agent', context_window: 922000, max_output_tokens: 128000, input_modalities: ['text', 'image'], supports_tools: true, reasoning_capability: { kind: 'effort', wire_shape: 'openai_responses_reasoning_effort', supported_levels: ['low', 'xhigh', 'max', 'ultra', 'persistent'] } }, { model_name: 'unknown', status: 'needs_configuration' }];
let dispose: (() => void) | undefined;
let host: HTMLElement;
let style: HTMLStyleElement;
afterEach(async () => { dispose?.(); host?.remove(); style?.remove(); await touch.emulateTouchInput(false); });

const touch = commands as unknown as {
  emulateTouchInput(enabled: boolean): Promise<void>;
  clickVisibleControl(selector: string, input: 'touch'): Promise<void>;
};

for (const surface of ['desktop', 'env'] as const) for (const width of [1280, 390]) {
  it(`keeps small context windows editable without reflow in ${surface} at ${width}px`, async () => {
    await page.viewport(width, 900);
    if (width === 390) await touch.emulateTouchInput(true);
    style = document.createElement('style'); style.textContent = surface === 'desktop' ? desktopCSS : envCSS + flowerCSS; document.head.append(style);
    host = document.createElement('div'); host.className = 'flower-surface'; document.body.append(host);
    const model = { ...catalog[0], max_output_tokens: 4096 };
    const [open, setOpen] = createSignal(true);
    const [provider, setProvider] = createSignal<FlowerProviderDraft>({ id: 'gateway', type: 'openai', models: [model], catalog_models: [model], model_selection: { selected_models: [model.model_name] } });
    dispose = render(() => <FloeProvider><FlowerProviderDialog open={open()} mode="edit" provider={provider()} keyConfigured webSearchKeyConfigured={false} onOpenChange={setOpen} onConfirm={draft => {
      const saved = serializeFlowerProvider(draft);
      setProvider({ ...saved, catalog_models: [model], models: resolveFlowerProviderModels(saved, [model]) }); setOpen(false);
    }} /></FloeProvider>, host);
    const edit = page.getByRole('button', { name: copy.catalog.edit, exact: true });
    await userEvent.click(edit);
    const input = page.getByRole('spinbutton', { name: copy.contextWindow, exact: true });
    const output = page.getByRole('spinbutton', { name: copy.maxOutput, exact: true });
    const warning = page.getByRole('button', { name: copy.catalog.lowContextWarning });
    const tooltip = page.getByRole('tooltip').filter({ hasText: copy.catalog.lowContextWarning });
    const bounds = () => {
      const field = input.element().getBoundingClientRect(), next = output.element().getBoundingClientRect();
      return [field.width, field.height, next.top - field.top, next.left - field.left, next.width, document.querySelector('[data-flower-model-editor]')!.getBoundingClientRect().height];
    };
    await userEvent.fill(input, '');
    expect(warning.query()).toBeNull();
    await userEvent.fill(input, '50000');
    expect(warning.query()).toBeNull();
    const normal = bounds();
    await userEvent.fill(input, '49999');
    await expect.element(warning).toBeVisible();
    await expect.element(input).toHaveFocus();
    await expect.element(input).toHaveAccessibleDescription(copy.catalog.lowContextWarning);
    expect(bounds()).toEqual(normal);
    warning.element().scrollIntoView({ block: 'center' });
    const button = warning.element(), box = button.getBoundingClientRect();
    expect(button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))).toBe(true);
    expect(box.right).toBeLessThan(input.element().getBoundingClientRect().left + parseFloat(getComputedStyle(input.element()).paddingInlineStart));
    if (width === 390) {
      await touch.clickVisibleControl(`#${CSS.escape(warning.element().id)}`, 'touch');
      await expect.element(warning).toHaveFocus();
    } else {
      await userEvent.hover(warning);
      await expect.element(tooltip).toBeVisible();
      await userEvent.unhover(warning);
      await userEvent.keyboard('{Tab}');
      await expect.element(warning).toHaveFocus();
    }
    await expect.element(tooltip).toBeVisible();
    expect(bounds()).toEqual(normal);
    const tip = tooltip.element().getBoundingClientRect();
    expect(tip.left).toBeGreaterThanOrEqual(0); expect(tip.right).toBeLessThanOrEqual(window.innerWidth);
    expect(tip.top).toBeGreaterThanOrEqual(0); expect(tip.bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(tooltip.element().scrollWidth).toBeLessThanOrEqual(tooltip.element().clientWidth);
    await userEvent.keyboard('{Escape}');
    await expect.element(tooltip).not.toBeInTheDocument();
    await expect.element(input).toHaveFocus();
    await userEvent.fill(input, '50000');
    expect(warning.query()).toBeNull();
    await userEvent.fill(input, '49999');
    await userEvent.click(page.getByRole('button', { name: copy.saveProvider, exact: true }));
    expect(provider().models[0].context_window).toBe(49999);
    setOpen(true); await userEvent.click(edit);
    await expect.element(input).toHaveValue(49999);
    await expect.element(warning).toBeVisible();
  });
}

for (const surface of ['desktop', 'env'] as const) for (const width of [1280, 390]) {
  it(`retains discovered gateway capabilities, warns on overrides and restores endpoint values in ${surface} at ${width}px`, async () => {
    await page.viewport(width, 900);
    style = document.createElement('style'); style.textContent = surface === 'desktop' ? desktopCSS : envCSS + flowerCSS; document.head.append(style);
    host = document.createElement('div'); host.className = 'flower-surface'; document.body.append(host);
    const [open, setOpen] = createSignal(true);
    const [provider, setProvider] = createSignal<FlowerProviderDraft>({ id: 'gateway', type: 'openai', base_url: 'http://127.0.0.1:3425/v1', models: [], model_selection: { selected_models: [] } });
    const confirm = vi.fn((draft: FlowerProviderDraft) => {
      const saved = serializeFlowerProvider(draft);
      setProvider({ ...saved, catalog_models: catalog, models: resolveFlowerProviderModels(saved, catalog) });
      setOpen(false);
    });
    dispose = render(() => <FloeProvider><FlowerProviderDialog open={open()} mode="edit" provider={provider()} onDiscoverModels={async () => ({ models: catalog })} keyConfigured webSearchKeyConfigured={false} onOpenChange={setOpen} onConfirm={confirm} /></FloeProvider>, host);
    await userEvent.click(page.getByRole('button', { name: copy.catalog.refresh, exact: true }));
    await expect.element(page.getByText(copy.catalog.inputUnknown, { exact: true })).toBeVisible();
    const selected = page.getByRole('checkbox', { name: 'Gateway Agent', exact: true });
    await userEvent.click(selected.element().closest('label')!);
    const save = () => page.getByRole('button', { name: copy.saveProvider, exact: true });
    await userEvent.click(save());
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][0].models[0]).toMatchObject({ context_window: 922000, max_output_tokens: 128000, input_modalities: ['text', 'image'], reasoning_capability: { supported_levels: ['low', 'xhigh', 'max', 'ultra', 'persistent'] } });
    expect(provider().model_selection?.model_overrides).toEqual([]);
    setOpen(true);
    await expect.element(selected).toBeChecked();
    await userEvent.click(page.getByRole('button', { name: copy.catalog.edit, exact: true }));
    const context = page.getByRole('spinbutton', { name: copy.contextWindow, exact: true });
    const editor = document.querySelector<HTMLElement>('[data-flower-model-editor]')!;
    expect(Array.from(editor.querySelectorAll('section > h4'), heading => heading.textContent)).toEqual([
      copy.catalog.editor.identity, copy.catalog.editor.limits, copy.catalog.editor.capabilities,
    ]);
    const box = (label: string) => page.getByRole('textbox', { name: label, exact: true }).element().getBoundingClientRect();
    const nameBox = box(copy.modelName), wireBox = box(copy.providerModelID);
    if (width === 390) expect(wireBox.top).toBeGreaterThanOrEqual(nameBox.bottom);
    else expect(wireBox.top).toBe(nameBox.top);
    const ratio = page.getByRole('spinbutton', { name: copy.catalog.editor.ratio });
    const budget = editor.querySelector('output')!;
    await userEvent.fill(ratio, '35');
    expect(budget.textContent).toBe('Usable input: 322,700 tokens');
    const output = page.getByRole('spinbutton', { name: copy.maxOutput, exact: true });
    await userEvent.fill(output, '64000');
    expect(budget.textContent).toBe('Usable input: 322,700 tokens');
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: editor, path: `__screenshots__/flower-inline-editor-${surface}-${width}.png` });
    await userEvent.fill(ratio, '50');
    expect(budget.textContent).toBe('Usable input: 461,000 tokens');
    await userEvent.fill(ratio, '');
    expect(budget.textContent).toBe('Usable input: 875,900 tokens');
    expect(confirm).toHaveBeenCalledTimes(1);
    await userEvent.fill(context, '102400000');
    await expect.element(page.getByText(/Endpoint reports/)).toBeVisible();
    expect(document.querySelector('[data-flower-input-budget]')?.textContent).toContain('Usable input:');
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!;
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth + 1);
    document.querySelector('[data-flower-capacity-warning]')?.scrollIntoView({ block: 'center' });
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: dialog, path: `__screenshots__/flower-gateway-${surface}-${width}.png` });
    await userEvent.click(page.getByRole('button', { name: copy.catalog.reset, exact: true }));
    await expect.element(context).toHaveValue(922000);
    expect(document.querySelector('[data-flower-capacity-warning]')).toBeNull();
    await userEvent.click(save());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(provider().model_selection?.model_overrides).toEqual([]);
    expect(provider().models[0].reasoning_capability?.supported_levels).toEqual(['low', 'xhigh', 'max', 'ultra', 'persistent']);
  });
}
