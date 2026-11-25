export function terminalGroupNameMatcher(name: string): (other: string) => boolean {
  const pattern = new RegExp(`^(?:${name.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')})$`, 'iu');
  return other => pattern.test(other);
}

export function terminalGroupNameKeys(names: readonly string[]): Map<string, string> {
  const keys = new Map<string, string>();
  const representatives = new Set<string>();
  for (const name of names) {
    if (!/[^\u0020-\u007e]/u.test(name)) {
      keys.set(name, name.toLowerCase());
      representatives.add(name.toLowerCase());
    }
  }
  for (const name of names) {
    if (keys.has(name)) continue;
    const match = terminalGroupNameMatcher(name);
    const representative = [...representatives].find(match) ?? name;
    keys.set(name, representative);
    representatives.add(representative);
  }
  return keys;
}
