import { createSignal } from 'solid-js';
import type { FlowerSurfaceAdapter } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { themeImportFilename, type ThemeImportKind } from './themeImportRequest';

type Request = { scope: string; id: string; kind: ThemeImportKind; install: (kind: ThemeImportKind, text: string) => Promise<void>; busy?: boolean; observed?: string };
const pending = new Map<string, Request>();
const [revision, refresh] = createSignal(0);
const key = (scope: string, thread: string) => JSON.stringify([scope, thread]);

export function expectThemeImport(scope: string, thread: string, id: string, kind: ThemeImportKind, install: Request['install']) {
  pending.set(key(scope, thread), {scope, id, kind, install});
  refresh(value => value + 1);
}

export function hasThemeImport(scope: string) {
  revision();
  return [...pending.values()].some(request => request.scope === scope);
}

export async function receiveThemeImport(scope: string, thread: string, turn: string, adapter: Pick<FlowerSurfaceAdapter,'loadTaskFiles' | 'loadTaskFile'>,
  signal: AbortSignal, available: () => boolean) {
  const target = key(scope, thread), request = pending.get(target);
  if (!request || request.busy || request.observed === turn || !available() || !adapter.loadTaskFiles || !adapter.loadTaskFile) return;
  request.busy = true;
  const current = () => !signal.aborted && available() && pending.get(target) === request;
  try {
    const files = await adapter.loadTaskFiles(thread, undefined, signal);
    if (!current()) return;
    const filename = themeImportFilename(request.id, request.kind);
    const file = files.working?.find(entry => entry.name === `scratch/${filename}`);
    if (!file && !files.working_truncated) { request.observed = turn; return; }
    const path = file?.path ?? `${files.working_path}/scratch/${filename}`;
    const limit = request.kind === 'terminal' ? 16 * 1024 : 128 * 1024;
    if (file && file.size > limit) throw new Error('Theme exceeds the import limit');
    const blob = await adapter.loadTaskFile(thread, path, true, signal);
    if (blob.size > limit) throw new Error('Theme exceeds the import limit');
    const text = await blob.text();
    if (!current()) return;
    pending.delete(target);
    refresh(value => value + 1);
    await request.install(request.kind, text);
    return true;
  } catch (error) {
    if (current()) request.observed = turn;
    throw error;
  } finally { request.busy = false; }
}
