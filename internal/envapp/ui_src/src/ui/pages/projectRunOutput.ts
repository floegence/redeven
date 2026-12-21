type Observation = {command: string; exit_code: number; output: string};

// The retired repository dialogue wrote a command, then its single-line Go JSON
// observation, for up to 24 rounds. The final answer followed the last pair.
const prefix = 'Running in selected repository: ';
const observation = '\n{"command":';

export function projectRunOutput(text: string) {
  const commands: Observation[] = [];
  let cursor = 0;
  while (commands.length < 24 && text.startsWith(prefix, cursor)) {
    const start = cursor + prefix.length;
    const marker = text.indexOf(observation, start);
    if (marker <= start || marker - start > 8192) break;
    const end = text.indexOf('\n', marker + 1);
    if (end < 0) break;
    try {
      const entry = JSON.parse(text.slice(marker + 1, end));
      if (entry.command !== text.slice(start, marker) || !Number.isSafeInteger(entry.exit_code)
        || typeof entry.output !== 'string' || Object.keys(entry).length !== 3) break;
      commands.push(entry);
      cursor = end + 1;
    } catch { break; }
  }
  // An unmatched or interrupted record has no reliable report boundary.
  const rest = text.slice(cursor);
  return {commands, report: rest.startsWith(prefix) ? '' : rest, log: rest.startsWith(prefix) ? rest : ''};
}
