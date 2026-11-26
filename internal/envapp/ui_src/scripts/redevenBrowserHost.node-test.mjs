import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('the browser helper serves private source commands and closes with its Runtime parent', { timeout: 15000 }, async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'rdb-'));
  const socketPath = path.join(directory, 's');
  const child = spawn(process.execPath, [fileURLToPath(new URL('./redevenBrowserHost.mjs', import.meta.url)), socketPath], { stdio: ['pipe', 'pipe', 'pipe'] });
  const exited = once(child, 'exit');
  let errors = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk; });
  t.after(async () => {
    child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGKILL'), 2000);
    await exited;
    clearTimeout(timer);
    await rm(directory, { recursive: true, force: true });
  });
  const output = readline.createInterface({ input: child.stdout });
  const [line] = await Promise.race([
    once(output, 'line', { signal: t.signal }),
    exited.then(([code]) => { throw new Error(`helper exited before ready (${code}): ${errors}`); }),
  ]);
  assert.deepEqual(JSON.parse(line), { type: 'ready', protocol_version: 1 });
  assert.equal((await stat(socketPath)).mode & 0o777, 0o600);
  assert.equal((await stat(directory)).mode & 0o777, 0o700);
  const open = (route, body, method = 'POST') => new Promise((resolve, reject) => {
    const request = http.request({ socketPath, path: route, method, headers: { 'content-type': 'application/json' } }, resolve);
    request.once('error', error => reject(new Error(`${method} ${route} (${body?.method ?? 'stream'}): ${error.message}; helper: ${errors}`, { cause: error })));
    request.end(body === undefined ? undefined : JSON.stringify(body));
  });
  const call = async (method, params = {}) => {
    const response = await open('/command', { id: 'request', method, params });
    let body = '';
    for await (const chunk of response) body += chunk;
    return JSON.parse(body);
  };
  assert.deepEqual(await call('source.inventory', { endpoint: 'extension:test', tabs: [] }), { id: 'request', result: [] });
  assert.deepEqual(await call('source.tool', { target: 'ungranted', request: { id: 'tool' } }), {
    id: 'request', result: { id: 'tool', target_id: 'ungranted', error: 'TARGET_CONNECTION_REQUIRED', result: { action_executed: false } },
  });
  assert.deepEqual(await call('invented.operation'), { id: 'request', error: 'BROWSER_COMMAND_INVALID' });
  assert.deepEqual(await call('view.acquire', { view: 'view', target: 'ungranted' }), { id: 'request', error: 'BROWSER_COMMAND_INVALID' });
  for (const [route, method] of [['/observe', 'POST'], ['/media?view=view', 'GET']]) {
    const response = await open(route, undefined, method);
    assert.equal(response.statusCode, 400);
    let body = '';
    for await (const chunk of response) body += chunk;
    assert.deepEqual(JSON.parse(body), { error: 'BROWSER_ROUTE_INVALID' });
  }
  child.stdin.end();
  const [code, signal] = await exited;
  assert.equal(code, 0, errors);
  assert.equal(signal, null);
});
