import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  SMOKE_ROOT,
  assertPortsFree,
  assertEnvGeometry,
  assertAcceptedReceipt,
  assertSmokeConfiguration,
  canonicalEvidence,
  dragQueuedTurnAfter,
  findDeepSeekProvider,
  isExpectedQueueOrderResponse,
  ownedManifestPIDs,
  orderedToolCommand,
  orderedPendingApprovalForTool,
  orderedToolPayload,
  prepareIsolatedProviderState,
  scanSecretLeaks,
  validateOrderedPresentationCheckpoints,
  withSensitiveState,
} from './smoke_flower_deepseek.mjs';

const expectedConfiguration = {
  root: SMOKE_ROOT,
  workspace: `${SMOKE_ROOT}/workspace`,
  model: 'deepseek-v4-flash-vision-exp',
  localUIPort: 43924,
  cdpPort: 43925,
  inspectorPort: 43926,
};

test('smoke configuration locks provenance and Vision while accepting distinct available ports', () => {
  assert.doesNotThrow(() => assertSmokeConfiguration(expectedConfiguration));
  for (const patch of [
    { model: 'deepseek-v4-pro' },
    { root: '/tmp/other' },
    { workspace: '/tmp/other/workspace' },
  ]) {
    assert.throws(() => assertSmokeConfiguration({ ...expectedConfiguration, ...patch }), /locked/u);
  }
  assert.doesNotThrow(() => assertSmokeConfiguration({ ...expectedConfiguration, localUIPort: 31000, cdpPort: 31001, inspectorPort: 31002 }));
  for (const patch of [{ localUIPort: 0 }, { cdpPort: 65536 }, { inspectorPort: 2.5 }, { cdpPort: 43924 }]) {
    assert.throws(() => assertSmokeConfiguration({ ...expectedConfiguration, ...patch }), /port/u);
  }
});

test('Desktop launch and cleanup record the actual allocated ports', async () => {
  const runner = await readFile(new URL('./smoke_flower_deepseek.sh', import.meta.url), 'utf8');
  assert.match(runner, /REDEVEN_DESKTOP_LOCAL_UI_BIND="127\.0\.0\.1:\$LOCAL_UI_PORT"/u);
  assert.match(runner, /local_ui: Number\(localUI\), cdp: Number\(cdp\), inspector: Number\(inspector\)/u);
  assert.match(runner, /LAUNCH_PID=\$!\ncapture_manifest/u);
  assert.match(runner, /SMOKE_SUITE.*computer/u);
  assert.doesNotMatch(runner, /4392[456]/u);
  assert.match(runner, /owned_pids=\$\(node .* owned-pids/u);
  assert.doesNotMatch(runner, /\$\{owned\[@\]\}/u);
});

test('computer launcher preserves explicit native qualification scope', async () => {
  const runner = await readFile(new URL('./check_computer_use_deepseek.sh', import.meta.url), 'utf8');
  const start = runner.indexOf('  export REDEVEN_FLOWER_SMOKE_SUITE=computer');
  const end = runner.indexOf('  export REDEVEN_FLOWER_SMOKE_MODEL', start);
  assert(start >= 0 && end > start);
  const block = runner.slice(start, end);
  for (const [flag, expected] of [['0', 'computer'], ['1', 'computer-native']]) {
    const command = block + String.fromCharCode(10) + 'node -p process.env.REDEVEN_FLOWER_SMOKE_SUITE';
    const result = execFileSync('bash', ['-eu', '-c', command], {env: {...process.env, REDEVEN_COMPUTER_NATIVE_E2E:flag}, encoding:'utf8'}).trim();
    assert.equal(result, expected);
  }
});

test('shell launch metadata preserves bundle, paths, ports, and model without argument drift', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'redeven-smoke-metadata-'));
  try {
    const stateRoot = path.join(root, 'state');
    const reportRoot = path.join(root, 'report');
    const manifest = Buffer.from('{"qualification_fixture":true}\n');
    const hash = createHash('sha256').update(manifest).digest('hex');
    const bundleRoot = path.join(stateRoot, 'desktop/bundles', hash);
    await mkdir(bundleRoot, { recursive: true });
    await mkdir(reportRoot);
    await writeFile(path.join(bundleRoot, 'desktop-bundle-manifest.json'), manifest);
    const runner = await readFile(new URL('./smoke_flower_deepseek.sh', import.meta.url), 'utf8');
    const block = runner.match(/node - "\$REPORT_ROOT\/run-config\.json"[^]*?\nNODE\n/u)?.[0];
    assert(block, 'production metadata writer must be exercised');
    const env = {
      ...process.env, ROOT_DIR: path.resolve(import.meta.dirname, '..'), SMOKE_ROOT: root,
      STATE_ROOT: stateRoot, USER_DATA_ROOT: path.join(root, 'user-data'),
      CACHE_ROOT: path.join(root, 'cache'), TEMP_ROOT: path.join(root, 'temp'),
      WORKSPACE_ROOT: path.join(root, 'workspace'), REPORT_ROOT: reportRoot,
      commit: 'fixture-commit', RUNTIME_PID: '12345', LOCAL_UI_PORT: '45110',
      CDP_PORT: '45111', INSPECTOR_PORT: '45112', REDEVEN_FLOWER_SMOKE_MODEL: expectedConfiguration.model,
    };
    execFileSync('bash', ['-eu', '-c', block], { env, stdio: 'pipe' });
    const config = JSON.parse(await readFile(path.join(reportRoot, 'run-config.json'), 'utf8'));
    assert.equal(config.root, root);
    assert.equal(config.stateRoot, stateRoot);
    assert.equal(config.userDataRoot, env.USER_DATA_ROOT);
    assert.equal(config.workspace, env.WORKSPACE_ROOT);
    assert.equal(config.model, expectedConfiguration.model);
    assert.equal(config.runtimePID, 12345);
    assert.deepEqual([config.localUIPort, config.cdpPort, config.inspectorPort], [45110, 45111, 45112]);
    assert.equal(config.bundleManifestSHA256, hash);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('shell exports one canonical root for provider setup, launch, evidence, and cleanup', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'redeven-smoke-root-'));
  try {
    const runner = await readFile(new URL('./smoke_flower_deepseek.sh', import.meta.url), 'utf8');
    const block = runner.match(/^SMOKE_ROOT=\$\{REDEVEN_FLOWER_SMOKE_ROOT[^]*?\nREPORT_ROOT=.*$/mu)?.[0];
    assert(block);
    const candidate = path.join(root, 'absent', '..', 'run');
    const output = execFileSync('bash', ['-eu', '-c', `${block}\nnode -e 'console.log(process.env.REDEVEN_FLOWER_SMOKE_ROOT)'`], {
      env: { ...process.env, REDEVEN_FLOWER_SMOKE_ROOT: candidate }, encoding: 'utf8',
    }).trim();
    const canonical = execFileSync('python3', ['-c', 'import os,sys; print(os.path.realpath(sys.argv[1]))', candidate], { encoding: 'utf8' }).trim();
    assert.equal(output, canonical);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('provider selection requires an exact DeepSeek provider key and forces the Vision model', () => {
  const selected = findDeepSeekProvider({
    current_model_id: 'deepseek-profile/deepseek-v4-pro',
    providers: [{
      id: 'deepseek-profile', type: 'deepseek', base_url: 'https://api.deepseek.com',
      models: [{ model_name: 'deepseek-v4-pro' }, { model_name: 'deepseek-v4-flash' }],
    }],
  }, { provider_api_keys: { 'deepseek-profile': 'smoke-test-secret' } });
  assert.equal(selected.currentModelID, 'deepseek-profile/deepseek-v4-flash-vision-exp');
  assert.equal(selected.provider.type, 'deepseek');
  assert.equal(selected.apiKey, 'smoke-test-secret');
  assert.throws(() => findDeepSeekProvider({
    providers: [{ id: 'deepseek-profile', type: 'deepseek', models: [{ model_name: 'deepseek-v4-flash' }] }],
  }, { provider_api_keys: {} }), /API key is missing/u);
});


test('Vision qualification normalizes only its isolated provider copy', () => {
  for (const models of [[], [{ model_name: 'deepseek-v4-flash-vision-exp' }]]) {
    const config = { ai: { providers: [{ id: 'ds', type: 'deepseek', model_selection: {}, models }] } };
    const original = structuredClone(config);
    const result = findDeepSeekProvider(config, { ai: { provider_api_keys: { ds: 'test-only-secret' } } });
    assert.deepEqual(config, original);
    assert.deepEqual(result.provider.model_selection, { selected_models: ['deepseek-v4-flash-vision-exp'] });
    assert.equal(result.provider.models, undefined);
  }
});

test('shipped DeepSeek catalog supplies image capability for qualification', async () => {
  const catalog = JSON.parse(await readFile(new URL('../internal/config/model_catalog.generated.json', import.meta.url), 'utf8'));
  const model = catalog.providers.deepseek.find((entry) => entry.model_name === expectedConfiguration.model);
  assert(model?.input_modalities.includes('image'));
  assert(model?.input_modalities.includes('text'));
});

test('canonical evidence unwraps the API envelope and preserves canonical IDs', () => {
  assert.deepEqual(canonicalEvidence({ status: 200, body: { ok: true, data: {
    thread: { thread_id: 'thread-1', active_run_id: 'run-1', run_status: 'running' },
    current: {
      thread_id: 'thread-1', turn_id: 'turn-1', activity: 'active',
      items: [{ id: 'message-1', kind: 'user' }, { id: 'tool-1', kind: 'tool' }],
      interactions: [{ id: 'approval-1' }],
    },
  } } }), {
    http_status: 200, thread_id: 'thread-1', run_id: 'run-1', turn_id: 'turn-1',
    status: 'running', activity: 'active', item_ids: ['message-1', 'tool-1'],
    message_ids: ['message-1'], interaction_ids: ['approval-1'], error_code: '',
  });
});

test('send receipts fail immediately with the typed server rejection', () => {
  assert.deepEqual(assertAcceptedReceipt(202, { ok: true, data: { thread_id: 'thread-1' } }), { thread_id: 'thread-1' });
  assert.throws(
    () => assertAcceptedReceipt(400, { ok: false, error: 'canonical request conflicts', error_code: 'request_conflict' }),
    /status=400 code=request_conflict error=canonical request conflicts/u,
  );
});

test('ordered checkpoint validation accepts stable prefixes and canonical DOM parity', () => {
  const checkpoint = (label, ids, statuses = []) => ({
    label,
    canonical_items: ids.map((id, index) => ({
      id, ordinal: index + 1,
      display: true,
      kind: id.startsWith('thinking:') ? 'thinking' : id.startsWith('tool:') ? 'tool' : id.startsWith('assistant:') ? 'assistant' : 'user',
      ...(id.startsWith('tool:') ? { activity_status: statuses.shift() ?? 'success' } : {}),
    })),
    canonical_display_ids: ids,
    dom_message_ids: [...ids],
  });
  const stages = [
    checkpoint('first-thinking', ['user:1', 'thinking:1']),
    checkpoint('tool-1-waiting', ['user:1', 'thinking:1', 'tool:1'], ['waiting']),
    checkpoint('tool-1-complete', ['user:1', 'thinking:1', 'tool:1'], ['success']),
    checkpoint('second-thinking', ['user:1', 'thinking:1', 'tool:1', 'thinking:2']),
    checkpoint('tool-2-waiting', ['user:1', 'thinking:1', 'tool:1', 'thinking:2', 'tool:2'], ['success', 'waiting']),
    checkpoint('final', ['user:1', 'thinking:1', 'tool:1', 'thinking:2', 'tool:2', 'assistant:1'], ['success', 'success']),
  ];
  assert.deepEqual(validateOrderedPresentationCheckpoints(stages), stages.at(-1).canonical_display_ids);
});

test('ordered checkpoint validation rejects duplicate, disappearance, reorder, and DOM drift', () => {
  const valid = {
    label: 'valid',
    canonical_items: [
      { id: 'user:1', ordinal: 1, kind: 'user', display: true },
      { id: 'thinking:1', ordinal: 2, kind: 'thinking', display: true },
    ],
    canonical_display_ids: ['user:1', 'thinking:1'],
    dom_message_ids: ['user:1', 'thinking:1'],
  };
  assert.throws(() => validateOrderedPresentationCheckpoints([{ ...valid, canonical_display_ids: ['user:1', 'user:1'] }]), /duplicate/u);
  assert.throws(() => validateOrderedPresentationCheckpoints([valid, {
    ...valid, label: 'disappeared', canonical_items: valid.canonical_items.slice(0, 1),
    canonical_display_ids: ['user:1'], dom_message_ids: ['user:1'],
  }]), /stable prefix/u);
  assert.throws(() => validateOrderedPresentationCheckpoints([valid, {
    ...valid, label: 'reordered', canonical_display_ids: ['thinking:1', 'user:1'], dom_message_ids: ['thinking:1', 'user:1'],
  }]), /displayable canonical/u);
  assert.throws(() => validateOrderedPresentationCheckpoints([{
    ...valid, dom_message_ids: ['thinking:1', 'user:1'],
  }]), /DOM order/u);
  assert.throws(() => validateOrderedPresentationCheckpoints([{
    ...valid, canonical_items: [{ id: 'user:1', ordinal: 2, kind: 'user', display: true }, { id: 'thinking:1', ordinal: 1, kind: 'thinking', display: true }],
  }]), /ordinals/u);
  assert.throws(() => validateOrderedPresentationCheckpoints([{
    ...valid,
    canonical_items: [
      { id: 'user:1', ordinal: 1, kind: 'user', display: true },
      { id: 'user:1', ordinal: 2, kind: 'interaction', display: false },
    ],
  }]), /duplicate/u);
  assert.throws(() => validateOrderedPresentationCheckpoints([valid, {
    ...valid,
    label: 'ordinal-changed',
    canonical_items: [
      { id: 'user:1', ordinal: 1, kind: 'user', display: true },
      { id: 'thinking:1', ordinal: 3, kind: 'thinking', display: true },
    ],
  }]), /stable prefix/u);
  assert.throws(() => validateOrderedPresentationCheckpoints([{
    ...valid,
    canonical_items: [
      { id: 'user:1', ordinal: 1, kind: 'user', display: true },
      { id: 'thinking:1', ordinal: 2, kind: 'thinking', display: false },
    ],
  }]), /displayable canonical/u);
});

test('runner requires one S15 and exactly fifteen passing scenarios', async () => {
  const runner = await readFile(new URL('./smoke_flower_deepseek.mjs', import.meta.url), 'utf8');
  assert.equal((runner.match(/remember\('S15'/gu) ?? []).length, 1);
  assert.match(runner, /output\.results\.length === 15/u);
  assert.match(runner, /retries: 0/u);
  assert.match(runner, /tool_name === 'terminal_exec'/u);
  assert.match(runner, /Do not emit assistant text before or between tool calls/u);
  assert.match(runner, /String\(output\)\.includes\(firstToken\)/u);
  assert.match(runner, /String\(output\)\.includes\(secondToken\)/u);
  assert.match(runner, /\.trim\(\) === finalText/u);
  assert.match(runner, /requestAnimationFrame\(\(\) => requestAnimationFrame\(resolve\)\)/u);
  assert.ok(runner.indexOf("`${label}-geometry.json`") < runner.indexOf('geometry overflowed the viewport'));
  assert.match(runner, /response_mode "select_or_write", choices_exhaustive false, and exactly two fixed choices: Alpha and Beta\. Leave write_label out/u);
  assert.doesNotMatch(runner, /response_mode "select"/u);
  assert.match(runner, /response_mode "select_or_write", choices_exhaustive false, exactly two fixed choices Alpha and Beta, and write_label "Other"/u);
  assert.doesNotMatch(runner, /choices Alpha, Beta, and Other/u);
  assert.doesNotMatch(runner, /setViewportSize/u);
  assert.doesNotMatch(runner, /fullPage\s*:\s*true/u);
  assert.doesNotMatch(runner, /\.dragTo\(/u);
  assert.match(runner, /expectedQueueIDs = \[\.\.\.initialQueueIDs\]\.reverse\(\)/u);
  assert.match(runner, /async function checkpoint\(page, config, label\)/u);
  assert.match(runner, /nativeViewport = await page\.evaluate\(\(\) => \(\{ width: innerWidth, height: innerHeight \}\)\)/u);
  assert.match(runner, /document\.querySelectorAll\('\[data-env-shell-background\]'\)\.length/u);
  assert.match(runner, /document\.querySelectorAll\('\[data-activity-flower-bottom-bar\]'\)\.length/u);
  assert.match(runner, /document\.querySelectorAll\('#redeven-activity-flower-product'\)\.length/u);
  assert.match(runner, /document\.querySelectorAll\('#redeven-flower-surface'\)\.length/u);
});

test('queued turn drag dispatches one shared native transfer through the target lower half', async () => {
  const calls = [];
  const dataTransfer = { dispose: async () => calls.push(['dispose']) };
  const page = {
    evaluateHandle: async () => {
      calls.push(['evaluateHandle']);
      return dataTransfer;
    },
  };
  const source = {
    dispatchEvent: async (...args) => calls.push(['source.dispatchEvent', ...args]),
    getAttribute: async () => 'true',
  };
  const target = {
    boundingBox: async () => ({ x: 10, y: 80, width: 100, height: 40 }),
    dispatchEvent: async (...args) => calls.push(['target.dispatchEvent', ...args]),
  };

  await dragQueuedTurnAfter(page, source, target);

  assert.deepEqual(calls, [
    ['evaluateHandle'],
    ['source.dispatchEvent', 'dragstart', { dataTransfer }],
    ['target.dispatchEvent', 'dragover', { dataTransfer, clientY: 118 }],
    ['target.dispatchEvent', 'drop', { dataTransfer, clientY: 118 }],
    ['dispose'],
  ]);
});

test('queued turn response predicate follows the PATCH transport contract and exact order', () => {
  const response = (method, threadID, orderedQueueIDs) => ({
    url: () => `http://127.0.0.1/_redeven_proxy/api/ai/threads/${threadID}/queue/order`,
    request: () => ({
      method: () => method,
      postDataJSON: () => ({ ordered_queue_ids: orderedQueueIDs }),
    }),
  });
  const expected = ['queue-second', 'queue-first'];

  assert.equal(isExpectedQueueOrderResponse(response('PATCH', 'thread-1', expected), 'thread-1', expected), true);
  assert.equal(isExpectedQueueOrderResponse(response('PUT', 'thread-1', expected), 'thread-1', expected), false);
  assert.equal(isExpectedQueueOrderResponse(response('PATCH', 'thread-2', expected), 'thread-1', expected), false);
  assert.equal(isExpectedQueueOrderResponse(response('PATCH', 'thread-1', [...expected].reverse()), 'thread-1', expected), false);
});

test('ordered tool evidence reads the typed activity payload and approval command', () => {
  const nested = {
    activity: { tool_id: 'call-1', presentation: { payload: { command: 'printf first', output: 'first' } } },
  };
  assert.deepEqual(orderedToolPayload(nested), { command: 'printf first', output: 'first' });
  assert.equal(orderedToolCommand({}, nested), 'printf first');

  const flattened = { activity: { tool_id: 'call-2', payload: { command: 'printf second' } } };
  assert.equal(orderedToolCommand({}, flattened), 'printf second');

  const approvalOnly = { activity: { tool_id: 'call-3', presentation: { payload: {} } } };
  const approvalCurrent = {
    interactions: [{ kind: 'approval', tool_call_id: 'call-3', resolved: false, approval: { command: 'printf third' } }],
  };
  assert.equal(orderedToolCommand(approvalCurrent, approvalOnly), 'printf third');
  assert.equal(orderedPendingApprovalForTool(approvalCurrent, approvalOnly)?.approval?.command, 'printf third');

  const segmentOnly = { id: 'tool:turn-1:call-4', activity: { presentation: { payload: {} } } };
  const segmentCurrent = {
    interactions: [{ kind: 'approval', tool_call_id: 'call-4', resolved: false, approval: { command: 'printf fourth' } }],
  };
  assert.equal(orderedToolCommand(segmentCurrent, segmentOnly), 'printf fourth');
  assert.equal(orderedPendingApprovalForTool({
    interactions: [{ ...segmentCurrent.interactions[0], resolved: true }],
  }, segmentOnly), undefined);
});

test('native viewport geometry rejects duplicate surfaces and document or preview overflow', () => {
  const valid = {
    viewport: { width: 1440, height: 900 },
    document_scroll: { body_height: 900, document_height: 900, body_width: 1440, document_width: 1440 },
    unique_surfaces: { env_shell: 1, activity_bottom_bar: 1, flower_product: 1, flower_surface: 1 },
    activity_bottom_bar: { x: 0, y: 850, width: 1440, height: 50, right: 1440, bottom: 900 },
    surface: { x: 100, y: 80, width: 1200, height: 700, right: 1300, bottom: 780 },
    rail: { x: 100, y: 80, width: 260, height: 700, right: 360, bottom: 780 },
    composer: { x: 380, y: 700, width: 900, height: 80, right: 1280, bottom: 780 },
    preview_window: null,
  };
  assert.doesNotThrow(() => assertEnvGeometry(valid, 'checkpoint'));
  assert.throws(() => assertEnvGeometry({
    ...valid,
    unique_surfaces: { ...valid.unique_surfaces, activity_bottom_bar: 2 },
  }, 'checkpoint'), /duplicate or missing/u);
  assert.throws(() => assertEnvGeometry({
    ...valid,
    document_scroll: { ...valid.document_scroll, document_width: 1444 },
  }, 'checkpoint'), /document exceeds/u);
  assert.throws(() => assertEnvGeometry({
    ...valid,
    preview_window: { x: 1200, y: 100, width: 300, height: 400, right: 1500, bottom: 500 },
  }, 'checkpoint'), /preview window exceeds/u);
  assert.throws(() => assertEnvGeometry({
    ...valid,
    activity_bottom_bar: { ...valid.activity_bottom_bar, bottom: 880 },
  }, 'checkpoint'), /not aligned/u);
});

test('port conflicts fail without killing the listener', async (t) => {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => listener.close());
  const port = listener.address().port;
  await assert.rejects(assertPortsFree([port]), /already in use/u);
  assert.equal(listener.listening, true);
});

test('cleanup selects only manifest PIDs with exact task provenance', () => {
  const manifest = {
    worktree: '/work/redeven-smoke', stateRoot: `${SMOKE_ROOT}/state`,
    pids: [101, 102, 103],
  };
  const observed = [
    { pid: 101, cwd: '/work/redeven-smoke/desktop', command: `/work/redeven-smoke/desktop/node_modules/electron --user-data-dir=${SMOKE_ROOT}/user-data` },
    { pid: 102, cwd: '/work/other/desktop', command: '/work/other/redeven run --state-root /tmp/other' },
    { pid: 103, cwd: '/work/redeven-smoke/desktop', command: `/work/redeven-smoke/desktop/.bundle/redeven run --state-root ${SMOKE_ROOT}/state` },
    { pid: 43824, cwd: '/work/redeven', command: 'redeven run --local-ui-bind localhost:43824' },
  ];
  assert.deepEqual(ownedManifestPIDs(manifest, observed), [101, 103]);
});

test('cleanup treats macOS /tmp and /private/tmp as the same owned root', async () => {
  const privateTmp = await import('node:fs').then(({ realpathSync }) => realpathSync('/tmp'));
  const smokeRoot = `/tmp/redeven-flower-smoke-${process.pid}`;
  const manifest = {
    worktree: '/work/redeven-smoke', stateRoot: `${smokeRoot}/state`, pids: [201],
  };
  const observed = [{
    pid: 201,
    cwd: '/work/redeven-smoke/desktop',
    command: `/work/redeven-smoke/desktop/.bundle/redeven run --state-root ${privateTmp}/${path.basename(smokeRoot)}/state`,
  }];
  const moduleURL = new URL('./smoke_flower_deepseek.mjs', import.meta.url).href;
  const result = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { ownedManifestPIDs } from ${JSON.stringify(moduleURL)};
    const [manifest, observed] = JSON.parse(process.argv[1]);
    process.stdout.write(JSON.stringify(ownedManifestPIDs(manifest, observed)));
  `, JSON.stringify([manifest, observed])], { env: { ...process.env, REDEVEN_FLOWER_SMOKE_ROOT: smokeRoot }, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(result), [201]);
  if (path.resolve(SMOKE_ROOT) !== smokeRoot && path.resolve(SMOKE_ROOT) !== path.join(privateTmp, path.basename(smokeRoot))) {
    assert.deepEqual(ownedManifestPIDs(manifest, observed), []);
  }
});

test('failure paths remove temporary config and secrets before returning', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'flower-smoke-sensitive-'));
  await assert.rejects(withSensitiveState(root, {
    config: { current_model_id: 'profile/deepseek-v4-flash' },
    secrets: { provider_api_keys: { profile: 'smoke-test-secret' } },
  }, async () => {
    throw new Error('expected failure');
  }), /expected failure/u);
  await assert.rejects(readFile(path.join(root, 'config.json')), /ENOENT/u);
  await assert.rejects(readFile(path.join(root, 'secrets.json')), /ENOENT/u);
  await rm(root, { recursive: true, force: true });
});

test('temporary credentials reject symbolic links without changing their target', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'flower-smoke-symlink-'));
  try {
    const state = path.join(root, 'state');
    const target = path.join(root, 'outside.json');
    await mkdir(state);
    await writeFile(target, 'outside state');
    await symlink(target, path.join(state, 'config.json'));
    await assert.rejects(withSensitiveState(state, { config: {}, secrets: {} }, async () => {}), /ELOOP/u);
    assert.equal(await readFile(target, 'utf8'), 'outside state');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('secret leak scan reports only paths and never secret content', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'flower-smoke-report-'));
  await mkdir(path.join(root, 'nested'));
  await writeFile(path.join(root, 'safe.json'), '{"configured":true}\n');
  assert.deepEqual(await scanSecretLeaks([root], 'smoke-test-secret'), []);
  await writeFile(path.join(root, 'nested', 'leak.log'), 'prefix smoke-test-secret suffix');
  const leaks = await scanSecretLeaks([root], 'smoke-test-secret');
  assert.equal(leaks.length, 1);
  assert.match(leaks[0], /leak\.log$/u);
  assert.doesNotMatch(JSON.stringify(leaks), /smoke-test-secret/u);
  await rm(root, { recursive: true, force: true });
});


test('Computer acceptance selects configured Flash without changing the current user model', () => {
  const config = { ai: { current_model_id: 'ds/deepseek-v4-flash-vision-exp', providers: [{ id: 'ds', type: 'deepseek', base_url: 'https://api.deepseek.com', model_selection: {selected_models: ['deepseek-flash']} }] } };
  const original = structuredClone(config);
  const secrets = { ai: { provider_api_keys: { ds: 'test-only-secret' } } };
  const options = {model: 'deepseek-flash', requireConfigured: true};
  const selected = findDeepSeekProvider(config, secrets, options);
  assert.deepEqual(selected.provider.model_selection.selected_models, ['deepseek-flash']);
  assert.deepEqual(config, original);
  config.ai.providers[0].model_selection.model_overrides = [{model_name:'deepseek-flash',wire_model_name:'other'}];
  assert.throws(() => findDeepSeekProvider(config, secrets, options), /exact Flash/u);
  config.ai.providers[0].model_selection = {selected_models:[]};
  assert.throws(() => findDeepSeekProvider(config, secrets, options), /exact Flash/u);
});

test('isolated computer suites select exact Flash before Desktop startup', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'flower-computer-provider-'));
  const source = path.join(root, 'source');
  const originalSuite = process.env.REDEVEN_FLOWER_SMOKE_SUITE;
  const originalScenario = process.env.REDEVEN_COMPUTER_UI_SCENARIO;
  try {
    await mkdir(source);
    const config = JSON.stringify({ai:{current_model_id:'ds/deepseek-v4-flash-vision-exp',providers:[{id:'ds',type:'deepseek',model_selection:{selected_models:['deepseek-flash']}}]}});
    const secrets = JSON.stringify({ai:{provider_api_keys:{ds:'test-only-secret'}}});
    await writeFile(path.join(source, 'config.json'), config);
    await writeFile(path.join(source, 'secrets.json'), secrets);
    for (const [suite, scenario, model] of [
      ['computer', '', 'deepseek-flash'],
      ['computer-native', 'native', 'deepseek-flash'],
      ['flower', '', 'deepseek-v4-flash-vision-exp'],
    ]) {
      process.env.REDEVEN_FLOWER_SMOKE_SUITE = suite;
      process.env.REDEVEN_COMPUTER_UI_SCENARIO = scenario;
      const target = path.join(root, suite);
      const metadata = path.join(root, suite + '.json');
      const selected = await prepareIsolatedProviderState(source, target, metadata);
      assert.equal(selected.currentModelID, 'ds/' + model);
      assert.equal(JSON.parse(await readFile(metadata, 'utf8')).model, model);
      assert.equal(JSON.parse(await readFile(path.join(target, 'config.json'), 'utf8')).ai.current_model_id, 'ds/' + model);
    }
    assert.equal(await readFile(path.join(source, 'config.json'), 'utf8'), config);
    assert.equal(await readFile(path.join(source, 'secrets.json'), 'utf8'), secrets);
  } finally {
    if (originalSuite === undefined) delete process.env.REDEVEN_FLOWER_SMOKE_SUITE;
    else process.env.REDEVEN_FLOWER_SMOKE_SUITE = originalSuite;
    if (originalScenario === undefined) delete process.env.REDEVEN_COMPUTER_UI_SCENARIO;
    else process.env.REDEVEN_COMPUTER_UI_SCENARIO = originalScenario;
    await rm(root, {recursive:true, force:true});
  }
});
