import '../../index.css';
import './terminal-workspace.css';
import { FloeConfigProvider, LayoutProvider } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { I18nProvider } from '../i18n';
import { writeStoredLanguagePreference } from '../i18n/storage';
import { TerminalGroupEditorDialog } from './TerminalGroupDialogs';

declare module 'vitest/browser' {
  interface BrowserCommands {
    openTerminalInstallGuide(): Promise<{url: string; isolated: boolean}>;
    installTerminalAgentIconRoutes(): Promise<void>;
  }
}

it.each([360, 1100])('keeps program availability, install guides and title options usable at %i pixels', async width => {
  await page.viewport(width, 760);
  await commands.installTerminalAgentIconRoutes();
  const root = document.documentElement;
  const wasDark = root.classList.contains('dark');
  root.classList.toggle('dark', width === 1100);
  onTestFinished(() => { root.classList.toggle('dark', wasDark); });
  writeStoredLanguagePreference('zh-CN');
  const host = document.body.appendChild(document.createElement('div'));
  const dispose = render(() => <FloeConfigProvider><LayoutProvider><I18nProvider><TerminalGroupEditorDialog open group={null} inventory={{default: 'zsh', choices: [{name:'zsh', path:'/bin/zsh'}], installedAgents:['pi', 'opencode']}} defaultWorkingDir="/workspace" onCancel={() => undefined} onSubmit={() => undefined} /></I18nProvider></LayoutProvider></FloeConfigProvider>, host);
  onTestFinished(() => { dispose(); host.remove(); writeStoredLanguagePreference('system'); });
  const trigger = page.getByRole('combobox');
  await page.getByRole('textbox').first().fill('Research');
  await trigger.click();
  const codex = page.getByRole('option', {name:'Codex', exact:true});
  await expect.element(codex).toHaveAttribute('aria-disabled', 'true');
  await expect.element(codex).toHaveAccessibleDescription('未安装');
  await expect.poll(() => document.querySelector<HTMLImageElement>('[role="option"] [data-terminal-agent-glyph="claude"] img')?.naturalWidth ?? 0).toBeGreaterThan(0);
  await expect.element(page.getByRole('option', {name:'Pi', exact:true})).toHaveAccessibleDescription('已安装');
  expect(codex.element().scrollWidth).toBeLessThanOrEqual(codex.element().clientWidth);
  const popup = codex.element().closest<HTMLElement>('[data-floe-popover-panel]')!;
  await Promise.all(popup.getAnimations().map(animation => animation.finished));
  await page.screenshot({element: popup, path:`__screenshots__/group-programs-${width}.png`});
  const link = page.getByRole('link', {name: 'Codex 安装指南'});
  const optionRect = codex.element().getBoundingClientRect();
  const guideRect = link.element().getBoundingClientRect();
  expect(guideRect.left).toBeGreaterThanOrEqual(optionRect.right - 1);
  expect(Math.abs(optionRect.top - guideRect.top)).toBeLessThan(1);
  expect(guideRect.right).toBeLessThanOrEqual(width);
  await userEvent.keyboard('{Tab}');
  await expect.element(link).toHaveFocus();
  expect(await commands.openTerminalInstallGuide()).toEqual({url: 'https://developers.openai.com/codex/cli/', isolated: true});
  await expect.element(trigger).toHaveTextContent('默认 Shell');
  await expect.element(codex).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await expect.element(trigger).toHaveFocus();
  await trigger.click();
  await userEvent.keyboard('{Home}{ArrowDown}{ArrowDown}{Enter}');
  await expect.element(trigger).toHaveTextContent('OpenCode');
  await expect.element(link).not.toBeInTheDocument();
  await expect.element(page.getByRole('textbox').first()).toHaveValue('Research');
  await expect.element(trigger).toHaveTextContent('OpenCode');
  await trigger.click();
  await page.getByRole('option', {name: 'Pi', exact: true}).click();
  const titles = page.getByRole('checkbox', {name: '在新会话中显示对话标题'});
  const preview = page.getByRole('checkbox', {name: '没有标题时显示首条用户消息'});
  await expect.element(titles).toBeChecked();
  await expect.element(preview).toBeChecked();
  const first = titles.element().closest('label')!.getBoundingClientRect();
  const second = preview.element().closest('label')!.getBoundingClientRect();
  expect(first.bottom).toBeLessThanOrEqual(second.top);
  expect(second.left).toBeGreaterThan(first.left);
  expect(second.right).toBeLessThanOrEqual(width);
  await page.screenshot({element: page.getByRole('dialog'), path: `__screenshots__/group-title-options-${width}.png`});
  (titles.element().closest('label') as HTMLLabelElement).click();
  await expect.element(preview).toBeDisabled();
});
