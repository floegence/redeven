import '../index.css';
import './flower-feature.css';
import { FloeProvider, useTheme } from '@floegence/floe-webapp-core';
import { exportShellTheme, resolvePortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { render } from 'solid-js/web';
import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { redevenShellPresets } from '../../../../../desktop/src/shared/appearanceFields';
import { resolveSystemTerminalThemeColors } from './widgets/TerminalPanel';

it('keeps the rendered appearance and editing state when a preset changes installation identity', async () => {
  const host = document.createElement('div'); document.body.append(host);
  const copies = redevenShellPresets.map((preset,index) => resolvePortableShellTheme(`copy-${index}`,JSON.parse(JSON.stringify(exportShellTheme(preset)))));
  const original = redevenShellPresets.find(preset => preset.name === 'hc-light')!;
  const custom = exportShellTheme(original);
  custom.palette.harbor = '#ac620c'; custom.parts = {'flower-link':'$harbor'}; custom.terminal = {brightRed:'#ff3322'};
  const modified = resolvePortableShellTheme('modified',custom);
  let theme!: ReturnType<typeof useTheme>;
  function Sample() {
    theme = useTheme();
    return <div class="redeven-settings-shell"><input value="theme draft"/><div class="flower-message-bubble-assistant"><a class="flower-chat-md-link" href="#link">README</a><code class="flower-chat-md-inline-code">theme</code></div></div>;
  }
  const dispose = render(() => <FloeProvider config={{storage:{namespace:'parity-test'},theme:{defaultTheme:'light',shellPresets:redevenShellPresets,additionalShellPresets:() => [...copies,modified]}}}><Sample/></FloeProvider>,host);
  const styles = () => {
    const root = getComputedStyle(document.documentElement), link = getComputedStyle(host.querySelector('a')!), code = getComputedStyle(host.querySelector('code')!);
    const preset = theme.shellPreset()!, mode = theme.resolvedTheme();
    return {text:root.color,background:root.backgroundColor,link:link.color,underline:link.textDecorationThickness,outline:code.outline,field:getComputedStyle(host.querySelector('input')!).borderColor,editor:preset.monaco?.[mode],terminal:resolveSystemTerminalThemeColors({},preset.semanticTokens as Record<string,string>)};
  };
  const settle = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  try {
    const input = host.querySelector('input')!; input.focus(); input.setSelectionRange(2,6);
    for (const [index,preset] of redevenShellPresets.entries()) {
      const mode = preset.mode as 'light'|'dark';
      theme.selectShellTheme(mode,preset.name); await settle(); const baseline = styles();
      if (preset.features?.includes('high-contrast')) {
        expect(baseline.underline, preset.name).toBe('2px');
        expect(baseline.outline, preset.name).toContain('solid');
      }
      theme.selectShellTheme(mode,copies[index].name); await settle(); expect(styles(),preset.name).toEqual(baseline);
      expect(document.activeElement).toBe(input); expect([input.selectionStart,input.selectionEnd]).toEqual([2,6]);
    }
    theme.selectShellTheme('light',original.name); await settle(); const baseline = styles();
    theme.selectShellTheme('light',modified.name); await settle();
    expect(styles()).toEqual({...baseline,link:'rgb(172, 98, 12)',terminal:{...baseline.terminal,brightRed:'#ff3322'}});
    await page.screenshot({path:'../../.vitest-attachments/independent-high-contrast.png'});
  } finally {dispose(); host.remove(); for (const key of Object.keys(localStorage)) if (key.startsWith('parity-test')) localStorage.removeItem(key);}
});
