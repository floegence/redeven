import type { TerminalGroup, TerminalGroupLauncher } from '../protocol/redeven_v1/sdk/terminal';
import { terminalGroupNameKeys } from '../protocol/redeven_v1/terminalGroupNames';
import { TERMINAL_AGENT_CLI_PRESENTATIONS } from './terminalAgentSessionPresentation';

export function shellDisplayName(shell: string): string {
  const names: Record<string, string> = {bash: 'Bash', zsh: 'Zsh', fish: 'Fish', sh: 'Sh', pwsh: 'PowerShell', nu: 'Nushell'};
  return Object.hasOwn(names, shell) ? names[shell]! : shell;
}

export function groupProgramName(launcher?: TerminalGroupLauncher, shell?: string): string {
  if (shell) return shellDisplayName(shell);
  return !launcher ? 'Shell' : launcher === 'pi' ? 'Pi' : TERMINAL_AGENT_CLI_PRESENTATIONS[launcher].label;
}

export function groupNameQualifiers(groups: readonly TerminalGroup[]): Map<string, string> {
  const seen = new Set<string>();
  const keys = terminalGroupNameKeys(groups.map(group => group.name));
  const duplicates = new Set<string>();
  for (const group of groups) {
    const key = keys.get(group.name)!;
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return new Map(groups.filter(group => duplicates.has(keys.get(group.name)!)).map(group => [group.id, groupProgramName(group.launcher, group.shell)]));
}
