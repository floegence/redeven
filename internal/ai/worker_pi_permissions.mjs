// Pi's documented permission hook only authorizes paths. Pi owns the tools,
// their inputs, their results and all subsequent turns.
import { lstatSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const files = ['read', 'edit', 'write', 'ls'];
const protectedNames = new Set(['.git', '.codex', '.agents']);

function allowed(root, tool, path) {
  if (!files.includes(tool) || typeof path !== 'string' || !path || /^[@~]|[^\S ]/u.test(path)) return false;
  const local = relative(root, resolve(root, path));
  if (isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) return false;
  if (!local) return tool === 'ls';
  let current = root;
  for (const component of local.split(sep)) {
    if (protectedNames.has(component.toLowerCase())) return false;
    current = join(current, component);
    const entry = lstatSync(current, { throwIfNoEntry: false });
    if (!entry) return tool === 'write';
    if (entry.isSymbolicLink() || (entry.isFile() && entry.nlink !== 1)) return false;
  }
  return true;
}

export default function permissions(pi) {
  pi.on('tool_call', (event, ctx) => {
    const path = event.input.path ?? (event.toolName === 'ls' ? '.' : '');
    if (!allowed(ctx.cwd, event.toolName, path)) {
      return { block: true, reason: 'Path outside the authorized working tree or unavailable.' };
    }
  });
}
