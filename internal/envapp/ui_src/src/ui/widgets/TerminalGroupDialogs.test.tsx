// @vitest-environment jsdom

import { render } from 'solid-js/web';
import { Show, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TerminalGroupEditorDialog, defaultTerminalGroupNameFromPath } from './TerminalGroupDialogs';

vi.mock('@floegence/floe-webapp-core/ui', async (importOriginal) => ({
  Popover: (await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>()).Popover,
  Checkbox: (await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>()).Checkbox,
  createFloatingPresence: (options: { open: () => boolean }) => ({
    mounted: () => Boolean(options.open()),
    exiting: () => false,
    state: () => (options.open() ? 'entered' : 'exited'),
  }),
  Button: (props: any) => (
    <button
      type={props.type ?? 'button'}
      class={props.class}
      disabled={props.disabled}
      title={props.title}
      aria-label={props['aria-label']}
      data-testid={props['data-testid']}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  ),
  Dialog: (props: any) => (
    <Show when={props.open}>
      <div data-testid="group-editor-dialog">
        <div>{props.title}</div>
        <div>{props.children}</div>
        <div>{props.footer}</div>
      </div>
    </Show>
  ),
  ConfirmDialog: () => null,
  DirectoryPicker: (props: any) => (
    <Show when={props.open}>
      <button data-testid="mock-directory-picker" onClick={() => {
        props.onOpenChange(false);
        queueMicrotask(() => props.onSelect('/workspace/services'));
      }}>
        {props.title}
      </button>
    </Show>
  ),
}));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('TerminalGroupEditorDialog', () => {
  const installedAgents = ['pi', 'codex', 'claude', 'opencode'];
  const inventory = {default: 'zsh', choices: [], installedAgents};
  const optionLabel = (option: Element) => option.querySelector('[data-program-label]')?.textContent;

  it('disables unavailable agents, links to their own guides and keeps the draft across installation changes', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const [installed, setInstalled] = createSignal<string[]>([]);
    const submit = vi.fn();
    const dispose = render(() => <TerminalGroupEditorDialog open group={null} inventory={{...inventory, installedAgents: installed()}} defaultWorkingDir="/work" onCancel={() => undefined} onSubmit={submit} />, host);
    const links = () => [...document.querySelectorAll('a')];
    const trigger = host.querySelector<HTMLButtonElement>('[role="combobox"]')!;
    expect(links()).toHaveLength(0);
    trigger.click();
    expect(links().map(link => [link.getAttribute('aria-label'), link.href])).toEqual([
      ['Pi installation guide', 'https://docs.pi.dev/latest/quickstart#1-install-pi'], ['Codex installation guide', 'https://developers.openai.com/codex/cli/'],
      ['Claude Code installation guide', 'https://code.claude.com/docs/en/setup'], ['OpenCode installation guide', 'https://opencode.ai/docs/#cli'],
    ]);
    expect(links().every(link => link.target === '_blank' && link.relList.contains('noopener'))).toBe(true);
    const name = host.querySelector('input')!;
    name.value = 'Research'; name.dispatchEvent(new InputEvent('input', {bubbles: true}));
    const codex = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => optionLabel(option) === 'Codex')!;
    expect(codex().getAttribute('aria-disabled')).toBe('true');
    expect(codex().getAttribute('aria-description')).toBe('Not installed');
    codex().click();
    expect(trigger.textContent).toBe('Default shell (Zsh)');
    setInstalled(['codex']);
    expect(codex().getAttribute('aria-description')).toBe('Installed');
    expect(links().some(link => link.getAttribute('aria-label')?.startsWith('Codex'))).toBe(false);
    codex().click();
    expect(trigger.textContent).toBe('Codex');
    expect(links()).toHaveLength(0);
    setInstalled([]);
    expect(name.value).toBe('Research');
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Not installed');
    name.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}));
    expect(submit).not.toHaveBeenCalled();
    dispose();
  });
  it('offers checked Claude naming only when choosing Claude Code', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const submit = vi.fn();
    const dispose = render(() => <TerminalGroupEditorDialog open group={null} defaultWorkingDir="/work"
      inventory={{...inventory, choices: [{name: 'zsh', path: '/bin/zsh'}]}} onCancel={() => undefined} onSubmit={submit} />, host);
    const naming = () => Array.from(host.querySelectorAll('label')).find(label => label.textContent?.includes('Generate missing titles with Claude'))?.querySelector('input');
    const choose = (program: string) => {
      host.querySelector<HTMLButtonElement>('[role="combobox"]')!.click();
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(option => optionLabel(option) === program)!.click();
    };
    expect(naming()).toBeUndefined();
    for (const program of ['Zsh', 'Pi', 'Codex', 'OpenCode', 'Default shell (Zsh)']) {
      choose('Claude Code');
      expect(naming()?.checked).toBe(true);
      choose(program);
      expect(naming()).toBeUndefined();
    }
    choose('Claude Code');
    naming()!.click();
    Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Confirm')!.click();
    expect(submit).toHaveBeenCalledWith('work', '/work', 'claude', true, false, false, '');
    dispose();
  });
  it('enables both Pi defaults when choosing an agent from an opted-out group', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const submit = vi.fn();
    const dispose = render(() => <TerminalGroupEditorDialog open inventory={inventory} group={{ id: 'g', name: 'Work', defaultWorkingDir: '/work', isDefault: false, sortOrder: 1, createdAtMs: 1, updatedAtMs: 1 }} defaultWorkingDir="/" onCancel={() => undefined} onSubmit={submit} />, host);
    const choose = (program: string) => {
      host.querySelector<HTMLButtonElement>('[role="combobox"]')!.click();
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => optionLabel(option) === program)!.click();
    };
    expect(host.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(false);
    choose('Pi');
    const checks = () => [...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    expect(checks().map(check => check.checked)).toEqual([true, true]);
    checks()[1]!.click();
    Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Confirm')!.click();
    expect(submit).toHaveBeenCalledWith('Work', '/work', 'pi', true, false, false, '');
    choose('Codex');
    expect(checks().map(check => check.checked)).toEqual([true]);
    dispose();
  });
  it('keeps the selected launcher when editing and supports an explicit return to Shell', () => {
    const host = document.createElement('div');
    const onSubmit = vi.fn();
    document.body.appendChild(host);
    const dispose = render(() => <TerminalGroupEditorDialog open
      group={{ id: 'g', name: 'API', defaultWorkingDir: '/work', launcher: 'claude', isDefault: false, sortOrder: 1, createdAtMs: 1, updatedAtMs: 1 }}
      inventory={{default: 'zsh', choices: [{name: 'bash', path: '/bin/bash'}, {name: 'zsh', path: '/bin/zsh'}], installedAgents: []}}
      defaultWorkingDir="/" onCancel={() => undefined} onSubmit={onSubmit} />, host);
    const trigger = host.querySelector<HTMLButtonElement>('button[role="combobox"]')!;
    expect(trigger.textContent).toBe('Claude Code');
    trigger.click();
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map(optionLabel)).toEqual(['Default shell (Zsh)', 'Pi', 'Codex', 'Claude Code', 'OpenCode', 'Bash', 'Zsh']);
    expect(options.slice(1, 5).map(option => option.querySelector('[data-terminal-agent-glyph]')?.getAttribute('data-terminal-agent-glyph'))).toEqual(['pi', 'codex', 'claude', 'opencode']);
    expect(options[3]?.getAttribute('aria-selected')).toBe('true');
    expect(options[3]?.getAttribute('aria-disabled')).toBe('true');
    const glyph = (element: Element) => element.querySelector('[data-terminal-shell-glyph]')?.innerHTML;
    expect(glyph(options[0]!)).toBeDefined();
    expect(glyph(options[0]!)).toBe(glyph(options[6]!));
    expect(glyph(options[5]!)).not.toBe(glyph(options[6]!));
    options[0]!.click();
    expect(trigger.textContent).toBe('Default shell (Zsh)');
    expect(glyph(host)).toBe(glyph(options[0]!));
    expect(onSubmit).not.toHaveBeenCalled();
    Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Confirm')!.click();
    expect(onSubmit).toHaveBeenCalledWith('API', '/work', '', false, false, false, '');
    trigger.click();
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => optionLabel(option) === 'Zsh')!.click();
    Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Confirm')!.click();
    expect(onSubmit).toHaveBeenLastCalledWith('API', '/work', '', false, false, false, 'zsh');
    dispose();
  });
  it('does not invent explicit shell choices without a runtime inventory', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const dispose = render(() => <TerminalGroupEditorDialog open group={null} defaultWorkingDir="/work" onCancel={() => undefined} onSubmit={() => undefined} />, host);
    host.querySelector<HTMLButtonElement>('[role="combobox"]')!.click();
    const options = [...document.querySelectorAll('[role="option"]')];
    expect(options.map(optionLabel)).toEqual(['Default shell', 'Pi', 'Codex', 'Claude Code', 'OpenCode']);
    expect(options.slice(1).every(option => option.getAttribute('aria-description') === 'Not verified' && option.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(host.querySelector('a')).toBeNull();
    dispose();
  });
  it('keeps a missing shell selected when changing the directory', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const submit = vi.fn();
    const dispose = render(() => <TerminalGroupEditorDialog open group={{id:'g', name:'Work', shell:'fish', defaultWorkingDir:'/work', isDefault:false, sortOrder:1, createdAtMs:1, updatedAtMs:1}} inventory={{default:'sh', choices:[]}} defaultWorkingDir="/" onCancel={() => undefined} onSubmit={submit} />, host);
    expect(host.querySelector('[role="combobox"]')?.textContent).toBe('Fish (unavailable)');
    host.querySelector<HTMLButtonElement>('[role="combobox"]')!.click();
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(optionLabel(options.at(-1)!)).toBe('Fish (unavailable)');
    expect(options.at(-1)?.getAttribute('aria-disabled')).toBe('true');
    host.querySelector<HTMLButtonElement>('[role="combobox"]')!.click();
    const path = host.querySelector<HTMLInputElement>('[data-testid="terminal-group-path-input"]')!;
    path.value = '/other';
    path.dispatchEvent(new InputEvent('input', {bubbles:true}));
    Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Confirm')!.click();
    expect(submit).toHaveBeenCalledWith('Work', '/other', '', false, false, false, 'fish');
    dispose();
  });
  it.each([false, true])('labels the startup directory when editing=%s', (editing) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const dispose = render(() => (
      <TerminalGroupEditorDialog
        open
        group={editing ? { id: 'services', name: 'Services', defaultWorkingDir: '/workspace/services', isDefault: false, sortOrder: 1, createdAtMs: 1, updatedAtMs: 1 } : null}
        defaultWorkingDir="/workspace"
        onCancel={() => undefined}
        onSubmit={() => undefined}
      />
    ), host);

    const pathInput = host.querySelector<HTMLInputElement>('[data-testid="terminal-group-path-input"]')!;
    expect(pathInput.closest('label')?.textContent).toContain('Startup directory');
    expect(pathInput.closest('label')?.textContent).not.toContain('Default path');
    expect(host.textContent).toContain(editing ? 'Edit group' : 'New group');
    dispose();
  });

  it('derives a new group name from the selected path until the user edits the name', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onSubmit = vi.fn();
    render(() => (
      <TerminalGroupEditorDialog
        open
        group={null}
        defaultWorkingDir="/Users/demo/projects/redeven"
        onCancel={() => undefined}
        onSubmit={onSubmit}
      />
    ), host);

    const inputs = host.querySelectorAll<HTMLInputElement>('input');
    const nameInput = inputs[0]!;
    const pathInput = host.querySelector<HTMLInputElement>('[data-testid="terminal-group-path-input"]')!;
    expect(nameInput.value).toBe('redeven');

    pathInput.value = '/workspace/backend';
    pathInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(nameInput.value).toBe('backend');

    nameInput.value = 'API';
    nameInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
    pathInput.value = '/workspace/frontend';
    pathInput.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(nameInput.value).toBe('API');
  });

  it('selects the default path through the shared directory picker', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    render(() => (
      <TerminalGroupEditorDialog
        open
        group={null}
        defaultWorkingDir="/Users/demo"
        onCancel={() => undefined}
        onSubmit={() => undefined}
      />
    ), host);

    host.querySelector<HTMLButtonElement>('[data-testid="terminal-group-path-picker-trigger"]')?.click();
    await Promise.resolve();
    expect(host.querySelector('[data-testid="group-editor-dialog"]')).toBeNull();
    const picker = host.querySelector<HTMLButtonElement>('[data-testid="mock-directory-picker"]');
    expect(picker).not.toBeNull();
    picker!.click();
    await Promise.resolve();

    expect(host.querySelector('[data-testid="group-editor-dialog"]')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('[data-testid="terminal-group-path-input"]')?.value).toBe('/workspace/services');
    expect(host.querySelectorAll<HTMLInputElement>('input')[0]?.value).toBe('services');
  });

  it('normalizes trailing separators when deriving a name', () => {
    expect(defaultTerminalGroupNameFromPath('/workspace/services///')).toBe('services');
    expect(defaultTerminalGroupNameFromPath('C:\\workspace\\client\\')).toBe('client');
    expect(defaultTerminalGroupNameFromPath('/')).toBe('/');
  });

  it('suggests an available name for each program in the same directory', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const submit = vi.fn();
    const dispose = render(() => <TerminalGroupEditorDialog open inventory={{...inventory, default: ''}} group={null} defaultWorkingDir="/work/app"
      groups={(['', 'pi', 'pi'] as const).map((launcher, index) => ({id: String(index), name: index === 2 ? 'app 2' : 'APP', launcher, isDefault: false, defaultWorkingDir: '/other/app', sortOrder: index, createdAtMs: 1, updatedAtMs: 1}))} onCancel={() => undefined} onSubmit={submit} />, host);
    const name = host.querySelector('input')!;
    expect(name.value).toBe('app 2');
    const choose = (label: string) => {
      host.querySelector<HTMLButtonElement>('[role="combobox"]')!.click();
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(option => optionLabel(option) === label)!.click();
    };
    choose('Pi');
    expect(name.value).toBe('app 3');
    expect(host.textContent).toContain('/other/app');
    host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    choose('OpenCode');
    expect(name.value).toBe('app');
    expect(host.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(true);
    Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Confirm')!.click();
    expect(submit).toHaveBeenCalledWith('app', '/work/app', 'opencode', true, false, false, '');
    choose('Claude Code');
    expect(name.value).toBe('app');
    choose('Codex');
    expect(name.value).toBe('app');
    const path = host.querySelector<HTMLInputElement>('[data-testid="terminal-group-path-input"]')!;
    path.value = '/work/other';
    path.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(name.value).toBe('other');
    choose('Default shell');
    expect(name.value).toBe('other');
    choose('Codex');
    Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Confirm')!.click();
    expect(submit).toHaveBeenCalledWith('other', '/work/other', 'codex', true, false, false, '');
    name.value = 'My group';
    name.dispatchEvent(new InputEvent('input', { bubbles: true }));
    choose('Pi');
    expect(name.value).toBe('My group');
    name.value = 'app';
    name.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Confirm')!.disabled).toBe(true);
    choose('OpenCode');
    expect(name.getAttribute('aria-invalid')).toBeNull();
    dispose();
  });
});
