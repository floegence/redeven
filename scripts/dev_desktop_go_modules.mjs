// Warm the developer's own Go cache while renderers build. Go remains the
// resolver and checksum authority. Never edit the checkout or print proxy URLs.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export function missingModules(cache, manifest, sums) {
  const locked = new Map(sums.trim().split(/\r?\n/u).map(line => {
    const [name, version, digest] = line.split(' ');
    return [name + '@' + version, digest];
  }));
  const missing = [];
  for (const { Path: name, Version: version } of manifest.Require ?? []) {
    if (manifest.Replace?.some(({ Old }) => Old.Path === name && (!Old.Version || Old.Version === version))) continue;
    const id = name + '@' + version;
    const sum = locked.get(id);
    if (!sum || !locked.has(id + '/go.mod')) continue;
    const escape = value => value.replace(/[A-Z]/gu, char => '!' + char.toLowerCase());
    const prefix = path.join(cache, 'cache/download', escape(name), '@v', escape(version));
    if (existsSync(path.join(cache, escape(id))) && existsSync(prefix + '.ziphash') && existsSync(prefix + '.mod') && !existsSync(prefix + '.partial')) continue;
    missing.push({ id, sum, prefix });
  }
  return missing;
}

// Go writes a temporary zip beside the final archive and renames it on success.
function downloadBytes(prefix) {
  try {
    const dir = path.dirname(prefix);
    const zip = path.basename(prefix) + '.zip';
    return readdirSync(dir).filter(name => name.startsWith(zip) && name !== zip + 'hash')
      .reduce((bytes, file) => bytes + statSync(path.join(dir, file)).size, 0);
  } catch { return 0; }
}

export async function downloadModule({ id, sum, prefix }, options, { tick = 10_000, timeout = 120_000 } = {}) {
  const started = performance.now();
  let progress = started, bytes = 0, timedOut = false;
  console.error('Downloading locked Go module ' + id);
  const child = spawn('go', ['mod', 'download', '-json', id], { ...options, stdio: ['ignore', 'pipe', 'ignore'] });
  let output = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  const timer = setInterval(() => {
    const now = performance.now(), current = downloadBytes(prefix);
    if (current > bytes) progress = now;
    bytes = current;
    const elapsed = Math.round((now - started) / 1000), idle = Math.round((now - progress) / 1000);
    console.error(id + ': ' + elapsed + 's elapsed, ' + bytes + ' bytes observed, no increase for ' + idle + 's.');
    if (now - progress >= timeout) {
      timedOut = true;
      child.kill('SIGKILL');
    }
  }, tick);
  try {
    const status = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (timedOut) throw new Error('Go module download stalled for ' + id + '. Check your build proxy and rerun dev_desktop.sh to retry.');
    if (status !== 0) throw new Error('Go could not verify or download ' + id + '. Check the network and go.sum before retrying.');
    const result = JSON.parse(output);
    if (result.Path + '@' + result.Version !== id || result.Sum !== sum || result.Error) throw new Error('Go module checksum or version mismatch for ' + id);
  } finally { clearInterval(timer); }
}

async function main() {
  const cwd = path.resolve(import.meta.dirname, '..');
  const options = { cwd, env: { ...process.env, GOWORK: 'off' } };
  const go = (...args) => execFileSync('go', args, { ...options, encoding: 'utf8', timeout: 30_000 }).trim();
  const modules = missingModules(go('env', 'GOMODCACHE'), JSON.parse(go('mod', 'edit', '-json')), readFileSync(path.join(cwd, 'go.sum'), 'utf8'));
  if (!modules.length) return;
  // Named downloads may update sum files. Keep each worker's inputs private.
  let failed = false;
  async function warmCache() {
    const scratch = mkdtempSync(path.join(tmpdir(), 'redeven-go-'));
    try {
      for (const file of ['go.mod', 'go.sum']) copyFileSync(path.join(cwd, file), path.join(scratch, file));
      while (!failed && modules.length) await downloadModule(modules.shift(), { ...options, cwd: scratch });
    } catch (error) {
      failed = true;
      throw error;
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  }
  const count = Math.min(4, modules.length);
  const completed = await Promise.allSettled(Array.from({ length: count }, warmCache));
  for (const item of completed) if (item.status === 'rejected') throw item.reason;
}

if (import.meta.main) main().catch(error => { console.error(error.message); process.exitCode = 1; });
