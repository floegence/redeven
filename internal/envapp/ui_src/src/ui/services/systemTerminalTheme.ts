import { terminalThemeRoles } from '@floegence/floe-webapp-core/themes';

function readShellTerminalToken(name: string, preset?: Readonly<Record<string, string | undefined>>) {
  return preset?.[name]?.trim() || (typeof document !== 'undefined' && getComputedStyle(document.documentElement).getPropertyValue(name).trim()) || undefined;
}

export function resolveSystemTerminalThemeColors<T extends Readonly<Record<string,string>>>(baseColors:T, presetTokens?: Readonly<Record<string,string | undefined>>): T & Record<string,string> {
  const background = readShellTerminalToken('--terminal-background', presetTokens) ?? baseColors.background;
  const foreground = readShellTerminalToken('--terminal-foreground', presetTokens) ?? baseColors.foreground;
  const selectionBackground = readShellTerminalToken('--selection-bg', presetTokens) ?? baseColors.selectionBackground ?? baseColors.selection;
  const selectionForeground = readShellTerminalToken('--selection-fg', presetTokens) ?? baseColors.selectionForeground;
  return {
    ...baseColors,
    ...(background ? { background, cursorAccent: background } : {}),
    ...(foreground ? { foreground, cursor: foreground } : {}),
    ...(selectionBackground ? { selectionBackground } : {}),
    ...(selectionForeground ? { selectionForeground } : {}),
    ...Object.fromEntries(terminalThemeRoles.flatMap(role => {
      const value = presetTokens?.[`--terminal-${role.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`];
      return value ? [[role,value]] : [];
    })),
  };
}
