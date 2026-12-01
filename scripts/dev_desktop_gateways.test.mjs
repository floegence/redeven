import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { developmentGatewayTargets, runDevelopmentGateways } from './dev_desktop_gateways.mjs';

async function fixture(context) {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), 'redeven-dev-gateways-')));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'profile');
  const store = path.join(root, 'local-environment/gateway/gateways.json');
  await mkdir(path.dirname(store), { recursive: true });
  const save = (records, schemaVersion = 5) => writeFile(store, JSON.stringify({ schema_version: schemaVersion, gateways: records }));
  const record = (connectionID, connection = { kind: 'local_host', runtime_root: root }, enabled = true) => ({
    connection_id: connectionID, local_enabled: enabled, connection,
  });
  return { root, directory, store, save, record };
}

test('uses distinct schema 5 connection IDs without rewriting records or selecting signed service identity', async context => {
  const { root, store, save, record } = await fixture(context);
  await save(['first', 'second'].map(id => ({ ...record(id), trust_profile: { gateway_id: 'signed-service' } })));
  const before = await readFile(store, 'utf8');
  const targets = await developmentGatewayTargets(root);
  assert.deepEqual(targets.map(target => target.gatewayID), ['first', 'second']);
  assert.deepEqual(targets.map(target => target.stateRoot), ['first', 'second'].map(id => path.join(root, 'gateways', id, 'state')));
  assert.equal(await readFile(store, 'utf8'), before);
});

test('preserves legacy service locations across the Desktop-owned schema migration', async context => {
  const { root, store, save, record } = await fixture(context);
  const current = record('saved-connection');
  const { connection_id, ...legacy } = current;
  await save([{ ...legacy, gateway_id: connection_id }], 4);
  const before = await readFile(store, 'utf8');
  const targets = await developmentGatewayTargets(root);
  assert.equal(await readFile(store, 'utf8'), before);
  await save([current]);
  assert.deepEqual(await developmentGatewayTargets(root), targets);
});

test('rejects unsupported schemas and never substitutes legacy or signed IDs for an invalid current connection ID', async context => {
  const { root, store, save, record } = await fixture(context);
  for (const schema of [0, 6, null, 'future']) {
    await save([record('local')], schema);
    const before = await readFile(store, 'utf8');
    await assert.rejects(developmentGatewayTargets(root), /Unsupported development Gateway store schema/u);
    assert.equal(await readFile(store, 'utf8'), before);
  }
  for (const connection_id of [undefined, '', '../escape']) {
    await save([{ ...record('local'), connection_id, gateway_id: 'legacy', trust_profile: { gateway_id: 'signed-service' } }]);
    await assert.rejects(developmentGatewayTargets(root), /Invalid development Gateway identity/u);
  }
  await rm(store);
  assert.deepEqual(await developmentGatewayTargets(root), []);
});

test('only manages local host Gateways explicitly saved in the selected profile, including default and symlinked roots', async context => {
  const { root, directory, save, record } = await fixture(context);
  context.mock.method(os, 'homedir', () => directory);
  const outside = path.join(directory, 'production');
  await mkdir(outside);
  await symlink(outside, path.join(root, 'escape'));
  await save([
    record('local'), record('disabled', undefined, false),
    record('ssh', { kind: 'ssh_host', runtime_root: root }),
    record('container', { kind: 'local_container', runtime_root: root }),
    record('url', { kind: 'url', base_url: 'https://example.test' }),
    record('external', { kind: 'local_host', runtime_root: outside }),
    record('symlink', { kind: 'local_host', runtime_root: path.join(root, 'escape') }),
    record('default', { kind: 'local_host', runtime_root: 'remote_default' }),
  ]);
  const targets = await developmentGatewayTargets(root);
  assert.deepEqual(targets.map(target => [target.gatewayID, target.enabled]), [
    ['local', true], ['disabled', false], ['external', true], ['symlink', true], ['default', true],
  ]);
  assert.equal(targets.at(-1).runtimeRoot, path.join(directory, '.redeven'));
  assert.equal(targets.find(target => target.gatewayID === 'symlink').runtimeRoot, outside);
  await save([record('../escape')]);
  await assert.rejects(developmentGatewayTargets(root), /Invalid development Gateway identity/u);
});

test('launches reuse compatible Gateway installations and cleanup includes removed and newly added connections', async context => {
  const { root, save, record } = await fixture(context);
  await save([record('local'), record('disabled', undefined, false)]);
  const calls = [];
  const createBinary = async stateRoot => {
    const binary = path.join(stateRoot, 'managed/bin/redeven-gateway');
    await mkdir(path.dirname(binary), { recursive: true });
    await writeFile(binary, `#!/usr/bin/env node\nrequire('node:fs').writeFileSync(${JSON.stringify(path.join(stateRoot, 'stopped'))}, process.argv.slice(2).join(' '));\n`);
    await chmod(binary, 0o700);
  };
  const options = { mode: 'start', stateRoot: root, sourceRoot: '/current-checkout', log: () => {}, dependencies: {
    ensureManagedGatewayServiceReady: async input => {
      calls.push(input);
      await createBinary(input.stateRoot);
    },
  } };
  await runDevelopmentGateways(options);
  await runDevelopmentGateways(options);
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].assetCacheRoot, calls[1].assetCacheRoot);
  for (const call of calls) {
    assert.notEqual(call.forceUpdate, true);
    assert.equal(call.sourceRuntimeRoot, '/current-checkout');
    await assert.rejects(stat(call.assetCacheRoot), { code: 'ENOENT' });
  }
  await save([record('added')]);
  const addedState = path.join(root, 'gateways/added/state');
  await createBinary(addedState);
  await runDevelopmentGateways({ ...options, mode: 'stop' });
  for (const state of [calls[0].stateRoot, addedState]) {
    assert.equal(await readFile(path.join(state, 'stopped'), 'utf8'), `service-stop --state-root ${state}`);
  }
  await assert.rejects(readFile(path.join(root, 'desktop/dev-gateways-v1.json')), { code: 'ENOENT' });
});

test('failed Gateways keep diagnostics and ownership while healthy Gateways can still start', async context => {
  const { root, save, record } = await fixture(context);
  await save([record('local'), record('healthy')]);
  const calls = [], messages = [];
  await runDevelopmentGateways({
    mode: 'start', stateRoot: root, sourceRoot: '/missing-source', log: message => messages.push(message),
    dependencies: {
      gatewayStartupFailureMessage: error => error.message,
      ensureManagedGatewayServiceReady: async input => {
        calls.push(input.gatewayID);
        if (input.gatewayID === 'local') throw new Error('members.json: unsupported schema_version 4');
      },
    },
  });
  assert.deepEqual(calls, ['local', 'healthy']);
  assert.ok(messages.some(message => message.includes('unsupported schema_version 4')));
  assert.ok(messages.some(message => message.includes('Desktop will open')));
  const ledger = JSON.parse(await readFile(path.join(root, 'desktop/dev-gateways-v1.json'), 'utf8'));
  assert.equal(ledger[0].gatewayID, 'local');
  assert.equal(ledger[1].gatewayID, 'healthy');
  await save([]);
  await runDevelopmentGateways({ mode: 'stop', stateRoot: root, sourceRoot: '/missing-source', log: () => {} });
});

test('cancellation still prevents starting another Gateway or reporting recoverable failure', async context => {
  const { root, save, record } = await fixture(context);
  await save([record('first'), record('second')]);
  const controller = new AbortController();
  const calls = [], messages = [];
  await assert.rejects(runDevelopmentGateways({
    mode: 'start', stateRoot: root, sourceRoot: '/source', signal: controller.signal,
    log: message => messages.push(message), dependencies: {
      ensureManagedGatewayServiceReady: async input => { calls.push(input.gatewayID); controller.abort(); throw new Error('canceled'); },
      gatewayStartupFailureMessage: error => error.message,
    },
  }), { name: 'AbortError' });
  assert.deepEqual(calls, ['first']);
  assert.equal(messages.some(message => message.includes('Desktop will open')), false);
});

test('cleanup refuses an inventory that does not match an exact saved Gateway service location', async context => {
  const { root, directory, save } = await fixture(context);
  await save([]);
  await mkdir(path.join(root, 'desktop'));
  await writeFile(path.join(root, 'desktop/dev-gateways-v1.json'), JSON.stringify([{ gatewayID: 'local', runtimeRoot: root, stateRoot: directory }]));
  await assert.rejects(runDevelopmentGateways({ mode: 'stop', stateRoot: root, sourceRoot: directory }), /does not match/u);
});

test('reuses verified Gateway packages only for matching complete build inputs', async context => {
  const { root, save, record } = await fixture(context);
  await save([record('local')]);
  const calls = [];
  const options = { mode: 'start', stateRoot: root, sourceRoot: '/current-checkout',
    buildKey: 'a'.repeat(64), sourceIdentity: { head: 'head', digest: 'digest' }, log: () => {}, dependencies: {
      verifySourceBuildIdentity: () => {},
      ensureManagedGatewayServiceReady: async input => {
        calls.push(input);
        await mkdir(input.assetCacheRoot, { recursive: true });
        await writeFile(path.join(input.assetCacheRoot, 'verified-package'), 'verified');
      },
    },
  };
  await runDevelopmentGateways(options);
  await runDevelopmentGateways(options);
  assert.equal(calls[0].assetCacheRoot, calls[1].assetCacheRoot);
  assert.equal(await readFile(path.join(calls[1].assetCacheRoot, 'verified-package'), 'utf8'), 'verified');
  await runDevelopmentGateways({ ...options, buildKey: 'b'.repeat(64) });
  assert.notEqual(calls[1].assetCacheRoot, calls[2].assetCacheRoot);
  for (const call of calls) {
    assert.notEqual(call.forceUpdate, true);
    assert.equal(call.sourceRuntimeRoot, '/current-checkout');
  }
});

test('removes a persistent Gateway cache if source changes during preparation', async context => {
  const { root, save, record } = await fixture(context);
  await save([record('local')]);
  let checks = 0, cacheRoot;
  await assert.rejects(runDevelopmentGateways({
    mode: 'start', stateRoot: root, sourceRoot: '/current-checkout', buildKey: 'a'.repeat(64),
    sourceIdentity: { head: 'head', digest: 'digest' }, log: () => {}, dependencies: {
      verifySourceBuildIdentity: () => { if (++checks === 2) throw new Error('Source changed during build'); },
      ensureManagedGatewayServiceReady: async input => { cacheRoot = input.assetCacheRoot; },
    },
  }), /Source changed/);
  await assert.rejects(stat(cacheRoot), { code: 'ENOENT' });
});
