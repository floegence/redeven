import '../index.css';
import '../../../../flower_ui/src/styles/flower.css';
import '../ui/widgets/file-browser-navigation.css';
import '../ui/widgets/terminal-workspace.css';
import { afterEach, expect, it } from 'vitest';
import { render } from 'solid-js/web';
import { redevenShellPresets } from '../../../../../desktop/src/shared/appearanceFields';
import palette from './interaction-palette.css?raw';
import { selectionColors } from './selectionContrast.test-support';

const root = document.documentElement;
let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.replaceChildren();
  root.classList.remove('dark', 'light');
  root.removeAttribute('style');
  delete root.dataset.floeShellTheme;
  delete root.dataset.floeThemeFeatures;
});

it('uses one selection across navigation and keeps task activity independent of selection', () => {
  const { background, contrast, mix, rgba } = selectionColors();
  const host = document.createElement('main');
  document.body.append(host);
  dispose = render(() => <div style={{ background: 'var(--sidebar)' }}>
    <div class="flower-component-shell" style={{ background: 'var(--sidebar)' }}>
      <div class="flower-thread-card flower-thread-card-active">
        <span class="flower-thread-list-title">Selected</span><span class="flower-thread-card-time">12:10</span>
        <span class="flower-thread-wave-bar" />
      </div>
    </div>
    <div class="file-tree-row" data-current>Files</div>
    <div class="terminal-view-row terminal-view-selected">Terminal</div>
    <span data-action style={{ background: 'var(--primary)' }} />
  </div>, host);
  const node = (selector: string) => host.querySelector<HTMLElement>(selector)!;
  const thread = node('.flower-thread-card');
  const wave = node('.flower-thread-wave-bar');
  for (const preset of redevenShellPresets) {
    root.removeAttribute('style');
    root.classList.toggle('dark', preset.mode === 'dark');
    root.classList.toggle('light', preset.mode === 'light');
    root.dataset.floeShellTheme = preset.name;
    root.dataset.floeThemeFeatures = (preset.features ?? []).join(' ');
    for (const [token, value] of Object.entries(preset.semanticTokens ?? {})) {
      if (value) root.style.setProperty(token, value);
    }
    // Read the settled palette, including the terminal row's fill transition.
    for (const animation of host.getAnimations({ subtree: true })) {
      if (animation instanceof CSSTransition) animation.finish();
    }
    const selected = background(thread);
    expect.soft(selected, preset.name).toEqual(background(node('.terminal-view-row')));
    expect.soft(selected, preset.name).toEqual(background(node('.file-tree-row')));
    expect.soft(selected, preset.name).not.toEqual(background(thread.parentElement));
    for (const label of ['.flower-thread-list-title', '.flower-thread-card-time']) {
      const ink = mix(rgba(getComputedStyle(node(label)).color), selected);
      expect.soft(contrast(ink, selected), preset.name + ' ' + label).toBeGreaterThanOrEqual(4.5);
    }
    expect.soft(contrast(background(wave), selected), preset.name + ' activity').toBeGreaterThanOrEqual(3);
    const activity = getComputedStyle(wave).backgroundColor;
    root.style.setProperty('--primary', 'var(--error)');
    expect.soft(getComputedStyle(wave).backgroundColor, preset.name).toBe(activity);
    expect.soft(background(thread), preset.name).toEqual(selected);
    expect.soft(getComputedStyle(node('[data-action]')).backgroundColor, preset.name).not.toBe(activity);
  }
});

it('resolves a custom navigation color independently from the action and task colors', () => {
  root.classList.add('light');
  root.dataset.floeShellTheme = 'user-palette';
  root.style.setProperty('--activity-bar-foreground-active', 'var(--info)');
  const sample = document.createElement('span');
  document.body.append(sample);
  const color = (role: string) => {
    sample.style.color = 'var(' + role + ')';
    return getComputedStyle(sample).color;
  };
  const roles = ['--floe-state-selected', '--redeven-choice-bg', '--redeven-filter-bg', '--redeven-selection-ink'];
  const initial = roles.map(color);
  const activity = color('--redeven-running');
  root.style.setProperty('--primary', 'var(--warning)');
  expect(roles.map(color)).toEqual(initial);
  root.style.setProperty('--activity-bar-foreground-active', 'var(--error)');
  roles.forEach((role, index) => expect(color(role), role).not.toBe(initial[index]));
  expect(color('--redeven-running')).toBe(activity);
  expect(color('--primary')).toBe(color('--warning'));
});

it('uses the local palette inside a plugin shadow root, even when the shell has the opposite mode', () => {
  root.classList.add('light');
  const host = document.createElement('div');
  document.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const styles = document.createElement('style');
  styles.textContent = palette;
  const plugin = document.createElement('div');
  plugin.dataset.floeTheme = '';
  plugin.className = 'redeven-plugin-flower dark';
  plugin.style.cssText = [
    '--background: black', '--foreground: white', '--muted-foreground: silver',
    '--activity-bar-foreground-active: skyblue', '--success: limegreen', '--info: initial',
    'color: var(--redeven-choice-fg)', 'background: var(--redeven-choice-bg)',
  ].join(';');
  shadow.append(styles, plugin);
  const { background, contrast, mix, rgba } = selectionColors();
  const choice = background(plugin);
  const activity = getComputedStyle(plugin).getPropertyValue('--redeven-running').trim();
  expect(activity).not.toBe('');
  expect(contrast(mix(rgba(getComputedStyle(plugin).color), choice), choice)).toBeGreaterThanOrEqual(4.5);
  plugin.style.setProperty('--activity-bar-foreground-active', 'coral');
  expect(background(plugin)).not.toEqual(choice);
  expect(getComputedStyle(plugin).getPropertyValue('--redeven-running').trim()).toBe(activity);
});
