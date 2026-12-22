import names from '../../ai/toolnames/migration.json';
import commands from '../../ai/toolnames/command_migration.json';

/** Read-only display/configuration lookup; never changes canonical activity identity. */
export function historicalToolName(name: string): string {
  const previous = Object.hasOwn(names, name) ? (names as Record<string, string>)[name] : name;
  return Object.hasOwn(commands, previous) ? (commands as Record<string, string>)[previous] : previous;
}
