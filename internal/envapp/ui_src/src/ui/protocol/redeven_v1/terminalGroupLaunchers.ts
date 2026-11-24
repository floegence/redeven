export const terminalGroupLaunchers = ['', 'pi', 'codex', 'claude', 'opencode'] as const;
export type TerminalGroupLauncher = typeof terminalGroupLaunchers[number];

export function supportsTerminalGroupLabels(launcher: TerminalGroupLauncher): boolean {
  return launcher === 'pi' || launcher === 'codex' || launcher === 'claude';
}
