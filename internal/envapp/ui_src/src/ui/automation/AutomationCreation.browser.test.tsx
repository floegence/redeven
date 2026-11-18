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
beforeEach(async () => {
  await page.viewport(1280, 900);
  localStorage.clear();
  localStorage.setItem("redeven_ui_language_preference", "en-US");
  api.writes = [];
  host = document.createElement("div");
  host.style.cssText = "height:850px;width:100%";
  document.body.append(host);
  dispose = render(() => <I18nProvider><AutomationWorkspace storageKey="creation-test" canWrite renderFlower={() => <div />} /></I18nProvider>, host);
});

it.each([390, 1280])("edits a whole prompt, picks inline values and retains each template at %ipx", async width => {
  await page.viewport(width, 780);
  await page.getByRole("button", { name: /Use a template/ }).click();
  await page.getByRole("button", { name: "Process each item" }).click();
  const textbox = page.getByRole("textbox", { name: "Workflow prompt" });
  const editor = textbox.element() as HTMLTextAreaElement;
  const initial = editor.value;
  const mark = document.querySelector('mark[data-slot]')!.getClientRects()[0], rect = editor.getBoundingClientRect();
  await userEvent.click(editor, { position: { x: mark.x - rect.x + 6, y: mark.y - rect.y + 6 } });
  await expect.element(page.getByRole('listbox')).toBeVisible();
  await page.getByRole('option', { name: 'record' }).click();
  await expect.element(textbox).toHaveValue(initial.replace('[file]', '[record]'));
  await userEvent.keyboard(navigator.platform.includes('Mac') ? '{Meta>}z{/Meta}' : '{Control>}z{/Control}');
  await expect.element(textbox).toHaveValue(initial);
  editor.setSelectionRange(initial.indexOf('[file]') + 2, initial.indexOf('[file]') + 2);
  await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}');
  await userEvent.keyboard('invoice');
  const custom = initial.replace('[file]', '[invoice]');
  await expect.element(textbox).toHaveValue(custom);
  await textbox.fill(custom + '\nMy own instructions.');
  await page.getByRole('button', { name: 'Compare options' }).click();
  expect(editor.value).toContain('Compare [the options I provide]');
  await page.getByRole('button', { name: 'Process each item' }).click();
  await expect.element(textbox).toHaveValue(custom + '\nMy own instructions.');
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /Use a template/ }).click();
  await expect.element(textbox).toHaveValue(custom + '\nMy own instructions.');
  await page.screenshot({path: `__screenshots__/automation-prompt-${width}.png`});
  await textbox.fill('');
  await expect.element(page.getByRole('button', { name: 'Send to Flower' })).toBeDisabled();
  expect(api.writes).toEqual([]);
});
afterEach(() => { dispose(); host.remove(); localStorage.clear(); });

it.each([390, 1280])('shows the Chinese template and inline menu in a dark surface at %ipx', async width => {
  dispose();
  await page.viewport(width, 850);
  localStorage.setItem('redeven_ui_language_preference', 'zh-CN');
  document.documentElement.classList.add('dark');
  try {
    dispose = render(() => <I18nProvider><AutomationWorkspace storageKey="chinese-preview" canWrite renderFlower={() => <div />} /></I18nProvider>, host);
    await page.getByRole('button', { name: /^模板填空/ }).click();
    await page.getByRole('button', { name: '跟踪变化' }).click();
    const editor = page.getByRole('textbox', { name: '流程提示词' }).element() as HTMLTextAreaElement;
    expect(editor.value).toContain('[每周一早上 9 点]');
    await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {})));
    await page.screenshot({ path: `__screenshots__/automation-prompts-zh-${width}.png` });
    const mark = document.querySelector('mark[data-slot]')!.getClientRects()[0], rect = editor.getBoundingClientRect();
    await userEvent.click(editor, { position: { x: mark.x - rect.x + 6, y: mark.y - rect.y + 6 } });
    await expect.element(page.getByRole('option', { name: '每天早上 9 点' })).toBeVisible();
    await page.screenshot({ path: `__screenshots__/automation-choices-zh-${width}.png` });
    await page.getByRole('option', { name: '每天早上 9 点' }).click();
    expect(editor.value).toContain('[每天早上 9 点]');
  } finally { document.documentElement.classList.remove('dark'); }
});

it("organizes creation by method instead of a business workflow", async () => {
  await expect.element(page.getByRole("button", { name: /Use a template/ })).toBeEnabled();
  await expect.element(page.getByRole("button", { name: /Design with Flower/ })).toBeEnabled();
  expect(document.querySelector(".automation-starters")?.textContent).not.toMatch(/News briefing|Cluster inspection/);
  await page.getByRole("button", { name: /Use a template/ }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(api.writes).toEqual([]);
});
