import "../../index.css";
import { render } from "solid-js/web";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { I18nProvider } from "../i18n";
import { AutomationWorkspace } from "./AutomationWorkspace";

const api = vi.hoisted(() => ({ writes: [] as unknown[] }));
vi.mock("../services/sessionHTTP", () => ({
  fetchSessionHTTP: vi.fn(),
  fetchSessionJSON: async (path: string, options: { method: string; body?: string }) => {
    if (options.method === "POST") api.writes.push(JSON.parse(options.body!));
    if (path.endsWith("/options")) return { models: [{ id: "provider/model", label: "Test model" }], default_directory: "/work" };
    if (path.endsWith("/workflows")) return [];
    throw new Error(path);
  },
}));
let dispose: () => void;
let host: HTMLDivElement;
const selectFile = vi.fn<(dir: string, accept: (path: string) => void) => void>();
const selectDirectory = vi.fn<(dir: string, accept: (path: string) => void) => void>();
beforeEach(async () => {
  await page.viewport(1280, 900);
  localStorage.clear();
  localStorage.setItem("redeven_ui_language_preference", "en-US");
  api.writes = [];
  host = document.createElement("div");
  host.style.cssText = "height:850px;width:100%";
  document.body.append(host);
  selectFile.mockReset(); selectDirectory.mockReset();
  dispose = render(() => <I18nProvider><AutomationWorkspace storageKey="creation-test" canWrite selectFile={selectFile} selectDirectory={selectDirectory} renderFlower={() => <div />} /></I18nProvider>, host);
});

async function openSlot(kind: string, keyboard = false) {
  const editor = host.querySelector('textarea')!, mark = host.querySelector<HTMLElement>(`mark[data-kind="${kind}"]`)!;
  mark.scrollIntoView({ block: 'nearest' });
  if (keyboard) {
    editor.focus(); const pos = Number(mark.dataset.slot) + 1; editor.setSelectionRange(pos, pos);
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
  } else {
    const box = mark.getClientRects()[0], rect = editor.getBoundingClientRect();
    await userEvent.click(editor, { position: { x: box.x - rect.x + 5, y: box.y - rect.y + 6 } });
  }
}

it.each([390, 1280])("edits a whole prompt, picks inline values and retains each template at %ipx", async width => {
  await page.viewport(width, 780);
  await page.getByRole("button", { name: /Use a template/ }).click();
  await page.getByRole("button", { name: "Batch processing" }).click();
  const textbox = page.getByRole("textbox", { name: "Workflow prompt" });
  const editor = textbox.element() as HTMLTextAreaElement;
  const initial = editor.value;
  await openSlot('execution');
  await page.getByRole('button', { name: 'Sequential', exact: true }).click();
  await expect.element(textbox).toHaveValue(initial.replace('[Parallel, up to 4 at a time]', '[Sequential]'));
  await userEvent.keyboard(navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}');
  await expect.element(textbox).toHaveValue(initial);
  await openSlot('execution', true);
  await userEvent.keyboard('{ArrowDown}');
  await page.getByRole('spinbutton', { name: 'Concurrency' }).fill('7');
  await page.getByRole('button', { name: 'Confirm: Concurrency' }).click();
  expect(editor.value).toContain('[Parallel, up to 7 at a time]');
  await openSlot('execution', true);
  await userEvent.keyboard('in pairs');
  const custom = initial.replace('[Parallel, up to 4 at a time]', '[in pairs]');
  await expect.element(textbox).toHaveValue(custom);
  await textbox.fill(custom + '\nMy own instructions.');
  await page.getByRole('button', { name: 'Decision analysis' }).click();
  expect((textbox.element() as HTMLTextAreaElement).value).toContain('mandatory criteria');
  await page.getByRole('button', { name: 'Batch processing' }).click();
  await expect.element(textbox).toHaveValue(custom + '\nMy own instructions.');
  await page.getByRole("button", { name: "Automations", exact: true }).click();
  await expect.element(page.getByRole('button', { name: /Use a template/ })).toHaveFocus();
  await page.getByRole("button", { name: /Use a template/ }).click();
  await expect.element(textbox).toHaveValue(custom + '\nMy own instructions.');
  await page.screenshot({path: `__screenshots__/automation-prompt-${width}.png`});
  await textbox.fill('');
  await expect.element(page.getByRole('button', { name: 'Send to Flower' })).toBeDisabled();
  expect(api.writes).toEqual([]);
});
afterEach(() => { dispose(); host.remove(); localStorage.clear(); });

it('preserves older notebook text until the author explicitly restores the template and supports undo', async () => {
  const legacy = 'Keep this [custom] older prompt exactly.\n';
  localStorage.setItem('creation-test:en-US:automation-prompts', JSON.stringify({ selected: 'batch', drafts: { batch: { text: legacy, aliases: { custom: ['old'] } } } }));
  await page.getByRole('button', { name: /Use a template/ }).click();
  const input = page.getByRole('textbox', { name: 'Workflow prompt' });
  await expect.element(input).toHaveValue(legacy);
  await page.getByRole('button', { name: 'Restore: Batch processing' }).click();
  expect((input.element() as HTMLTextAreaElement).value).toContain('failure manifest');
  await userEvent.keyboard(navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}');
  await expect.element(input).toHaveValue(legacy);
});

it.each([390, 1280])('shows the Chinese template and inline menu in a dark surface at %ipx', async width => {
  dispose();
  await page.viewport(width, 850);
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  document.documentElement.classList.add('dark');
  try {
    dispose = render(() => <I18nProvider><AutomationWorkspace storageKey="chinese-preview" canWrite renderFlower={() => <div />} /></I18nProvider>, host);
    await page.getByRole('button', { name: /^模板填空/ }).click();
    await page.getByRole('button', { name: '增量追踪' }).click();
    const editor = page.getByRole('textbox', { name: '流程提示词' }).element() as HTMLTextAreaElement;
    expect(editor.value).toContain('[每天 09:00');
    await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
    await page.screenshot({ path: `__screenshots__/automation-prompts-zh-${width}.png` });
    await openSlot('schedule');
    await expect.element(page.getByRole('spinbutton', { name: '分钟' })).toBeVisible();
    await page.screenshot({ path: `__screenshots__/automation-choices-zh-${width}.png` });
    await page.getByLabelText('时间', { exact: true }).fill('18:45');
    await page.getByRole('button', { name: /: 每天$/ }).click();
    expect(editor.value).toContain('[每天 18:45');
    await openSlot('schedule', true);
    await page.getByRole('spinbutton', { name: '分钟' }).fill('45');
    await page.getByRole('button', { name: /: 固定间隔$/ }).click();
    expect(editor.value).toContain('[每 45 分钟]');
    expect(host.scrollWidth).toBeLessThanOrEqual(width);
  } finally { document.documentElement.classList.remove('dark'); }
});

it('inserts exact filesystem paths, honors cancellation and rejects a late selection after switching templates', async () => {
  await page.getByRole('button', { name: /Use a template/ }).click();
  const textbox = page.getByRole('textbox', { name: 'Workflow prompt' });
  const original = (textbox.element() as HTMLTextAreaElement).value;
  await openSlot('source', true);
  await page.getByRole('button', { name: 'Choose file' }).click();
  expect(selectFile.mock.calls[0][0]).toBe('/work');
  expect((textbox.element() as HTMLTextAreaElement).value).toBe(original);
  await openSlot('source', true);
  await page.getByRole('button', { name: 'Choose directory' }).click();
  selectDirectory.mock.calls[0][1]('/data/[Q1] reports');
  await expect.element(textbox).toHaveValue(original.replace('[/work]', '[/data/[Q1] reports]'));
  await openSlot('source', true);
  await page.getByRole('button', { name: 'Choose file' }).click();
  selectFile.mock.calls.at(-1)![1]('/data/[Q1] reports/source.md');
  await expect.element(textbox).toHaveValue(original.replace('[/work]', '[/data/[Q1] reports/source.md]'));
  await openSlot('output', true);
  await page.getByRole('button', { name: 'Choose directory' }).click();
  await page.getByRole('button', { name: 'Iterative review' }).click();
  selectDirectory.mock.calls.at(-1)![1]('/wrong');
  const review = (textbox.element() as HTMLTextAreaElement).value;
  expect(review).not.toContain('/wrong');
  expect(review).toContain('after three rounds');
  expect(api.writes).toEqual([]);
});

it("organizes creation by method instead of a business workflow", async () => {
  expect([...document.querySelectorAll('.automation-starters [data-starter]')].map(icon => icon.getAttribute('data-starter'))).toEqual(['blank', 'template', 'guided']);
  expect(document.querySelector('.automation-home header button')).toBeNull();
  expect(document.querySelector('[data-starter="guided"] .redeven-flower-icon')).not.toBeNull();
  await expect.element(page.getByRole("button", { name: /Use a template/ })).toBeEnabled();
  await expect.element(page.getByRole("button", { name: /Design with Flower/ })).toBeEnabled();
  expect(document.querySelector(".automation-starters")?.textContent).not.toMatch(/News briefing|Cluster inspection/);
  await page.getByRole("button", { name: /Use a template/ }).click();
  await expect.element(page.getByRole('region', { name: 'Use a template' })).toBeVisible();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(api.writes).toEqual([]);
});
