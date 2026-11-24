export const terminalGroupLaunchers = ['', 'pi', 'codex', 'claude', 'opencode'] as const;
export type TerminalGroupLauncher = typeof terminalGroupLaunchers[number];

export function supportsTerminalGroupLabels(launcher: TerminalGroupLauncher): boolean {
  return terminalGroupLaunchers.includes(launcher);
}
