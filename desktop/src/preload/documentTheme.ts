/// <reference lib="dom" />
import { customShellPreset } from '../shared/customShellThemes';
import type { DesktopRendererThemeSnapshot } from '../shared/desktopTheme';

export function createDocumentThemeProjection() {
  let previous: string[] = [];
  return (root: HTMLElement, snapshot: DesktopRendererThemeSnapshot) => {
    const entry = snapshot.shellThemes.custom?.find(item => item.id === snapshot.activeShellTheme);
    const preset = customShellPreset(snapshot.shellThemes.custom, snapshot.activeShellTheme);
    const tokens = Object.entries(preset?.semanticTokens ?? {});
    for (const name of previous) root.style.removeProperty(name);
    for (const [name, value] of tokens) if (value) root.style.setProperty(name, value);
    previous = tokens.map(([name]) => name);
    root.dataset.floeShellTheme = entry?.document.base ?? snapshot.activeShellTheme;
    root.style.colorScheme = snapshot.resolvedTheme;
  };
}
