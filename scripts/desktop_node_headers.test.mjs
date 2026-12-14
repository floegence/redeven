import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

test('Desktop node-gyp downloads, checks and extracts Electron headers into an empty cache', async context => {
  const desktop = createRequire(new URL('../desktop/package.json', import.meta.url));
  const version = desktop('electron/package.json').version;
  const root = mkdtempSync(join(tmpdir(), 'redeven-electron-headers-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const header = 'include/node/node.h';
  const folder = `node-v${version}`;
  mkdirSync(join(root, folder, 'include/node'), { recursive: true });
  writeFileSync(join(root, folder, header), 'test header\n');
  const archive = execFileSync('tar', ['-czf', '-', `${folder}/${header}`], { cwd: root });
  const checksum = createHash('sha256').update(archive).digest('hex');
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.url);
    if (request.url === `/v${version}/${folder}-headers.tar.gz`) return response.end(archive);
    if (request.url === `/v${version}/SHASUMS256.txt`) return response.end(`${checksum}  ${folder}-headers.tar.gz\n`);
    response.writeHead(404).end();
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  context.after(() => server.close());
  await promisify(execFile)(process.execPath, [desktop.resolve('node-gyp/bin/node-gyp.js'), 'install',
    `--target=${version}`, `--devdir=${root}/cache`, `--dist-url=http://127.0.0.1:${server.address().port}`,
  ], { cwd: root, timeout: 30000, env: { ...process.env, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' } });
  assert.ok(requests.includes(`/v${version}/SHASUMS256.txt`));
  assert.equal(readFileSync(join(root, 'cache', version, header), 'utf8'), 'test header\n');
});
