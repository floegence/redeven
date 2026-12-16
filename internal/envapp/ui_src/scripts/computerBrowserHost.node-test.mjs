import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter, once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright';
import { admittedPage, createComputerBrowserHost } from './computerBrowserHost.mjs';

test('the Runtime host shares one connection, isolates pending navigation, and fences private Flower control', { timeout: 30000 }, async t => {
  let navigationStarted, finishNavigation;
  const started = new Promise(resolve => { navigationStarted = resolve; });
  const server = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    if (request.url === '/pending') {
      navigationStarted();
      finishNavigation = () => response.end('<title>Completed</title><input aria-label="Name">');
    } else response.end('<title>Available</title><input aria-label="Name">');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const directory = await mkdtemp(path.join(tmpdir(), 'redeven-shared-browser-'));
  t.after(async () => { server.closeAllConnections(); server.close(); });
  const context = await chromium.launchPersistentContext(directory, { headless: true, args: ['--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'] });
  let host;
  const connect = chromium.connectOverCDP.bind(chromium);
  t.after(async () => {
    chromium.connectOverCDP = connect;
    finishNavigation?.();
    await host?.close();
    await context.close();
    await rm(directory, { recursive: true, force: true });
  });
  let port;
  for (let attempt = 0; !port; attempt++) {
    try { port = (await readFile(path.join(directory, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!port && attempt >= 100) throw new Error('DevTools port was not published');
    if (!port) await new Promise(resolve => setTimeout(resolve, 25));
  }
  const endpoint = `http://127.0.0.1:${port}`;
  const pages = [await context.newPage(), await context.newPage(), await context.newPage()];
  const descriptors = [];
  for (let index = 0; index < pages.length; index++) {
    await pages[index].goto(origin);
    const probe = await context.newCDPSession(pages[index]);
    const { targetInfo } = await probe.send('Target.getTargetInfo');
    await probe.detach();
    descriptors.push({ id: `source-${index}`, endpoint, tab: targetInfo.targetId, context: targetInfo.browserContextId || 'default' });
  }
  // Inject one attach race on the real, already-created page. The helper
  // must find it without opening or navigating a second tab.
  const attach = context.newCDPSession.bind(context);
  let attempts = 0;
  context.newCDPSession = async page => {
    if (page === pages[0] && ++attempts === 1) throw new Error('attachment pending');
    return attach(page);
  };
  try {
    assert.equal(await admittedPage(context.browser(), descriptors[0].tab, descriptors[0].context), pages[0]);
    assert.equal(attempts, 2);
  } finally { context.newCDPSession = attach; }
  let connections = 0;
  chromium.connectOverCDP = (...args) => { connections++; return connect(...args); };
  host = await createComputerBrowserHost({});
  await Promise.all([host.admit(descriptors[0]), host.admit(descriptors[0]), host.admit(descriptors[1])]);
  assert.equal(connections, 1, 'Flower sources reuse the Runtime browser connection');
  await assert.rejects(host.admit({ ...descriptors[0], id: 'alias' }), /BROWSER_SOURCE_ALREADY_ADMITTED/u);
  await assert.rejects(host.admit({ ...descriptors[2], id: 'source-0' }), /BROWSER_SOURCE_IDENTITY_CHANGED/u);
  await assert.rejects(host.admit({ ...descriptors[0], id: 'endpoint-alias', endpoint: endpoint.replace('127.0.0.1', 'localhost') }), /BROWSER_SOURCE_ALREADY_ADMITTED/u);
  const tool = (target, tool_name, args = {}, extra = {}) => host.tool(target, { tool_name, args, allowed_origins: [origin], script_operation: true, ...extra });
  const pending = tool('source-0', 'browser_navigate', { url: origin + '/pending' });
  await started;
  const busy = await tool('source-0', 'computer.action', {action:'type',text:'must not run'});
  assert.equal(busy.error, 'TARGET_IN_USE');
  assert.deepEqual(busy.result, {action_executed:false});
  const wrongIdentity = await tool('source-1', 'computer.action', {action:'type',text:'must not run'}, {target_id:'source-0'});
  assert.equal(wrongIdentity.error, 'INVALID_REQUEST');
  assert.deepEqual(wrongIdentity.result, {action_executed:false});
  const healthy = await tool('source-1', 'computer_observe');
  assert.equal(healthy.error, undefined);
  assert.ok(healthy.result.observation.nodes.some(node => node.name === 'Name'));
  finishNavigation();
  assert.equal((await pending).error, undefined);
  const cancelled = assert.rejects(tool('source-1', 'computer.action', { action: 'fill', selector: { role: 'textbox', name: 'Name' }, text: 'Must not run' }), /BROWSER_TOOL_CANCELLED/u);
  await host.cancel('source-1');
  await cancelled;
  assert.equal(await pages[1].getByRole('textbox', { name: 'Name' }).inputValue(), '', 'Cancellation before dispatch cannot run the later input');
  const afterCancel = await tool('source-1', 'computer_observe');
  assert.equal(afterCancel.error, undefined);
  assert.equal(afterCancel.safety.level, 'routine', 'Internal cancellation is not a user takeover');
  const waiting = tool('source-1', 'computer.action', {action:'wait', selector:{role:'button', name:'Absent'}, state:'visible', timeout_ms:20000});
  await new Promise(resolve => setTimeout(resolve, 100));
  await host.cancel('source-1');
  const interrupted = await waiting;
  assert.notEqual(interrupted.safety?.reason_codes?.includes('user_control'), true);
  assert.equal((await tool('source-1', 'computer_observe')).safety.level, 'routine');
  const navigation = tool('source-1', 'browser_navigate', {url:origin+'/pending'});
  await new Promise(resolve => setTimeout(resolve, 100));
  const cancellation = host.cancel('source-1');
  finishNavigation();
  await cancellation;
  const navigationResult = await navigation;
  assert.notEqual(navigationResult.safety?.reason_codes?.includes('user_control'), true);
  // The previous document can still be loaded while the canceled request
  // commits. Synchronize the fixture with its exact destination, not that
  // previous load state; the tool itself must not retry navigation.
  await pages[1].waitForURL(origin + '/pending', { waitUntil: 'load' });
  assert.equal((await tool('source-1', 'computer_observe')).safety.level, 'routine', 'Drained navigation keeps same-target observation available');
  const recoveredScreenshot = await tool('source-1', 'computer_capture_screenshot', {}, { recovery_observation: true });
  assert.equal(recoveredScreenshot.error, undefined, JSON.stringify(recoveredScreenshot));

  host.privacy('source-0', true);
  const privateResult = await tool('source-0', 'computer_observe');
  assert.equal(privateResult.error, 'TARGET_IN_USE');
  assert.deepEqual(privateResult.result, {action_executed:false});
  assert.equal((await tool('source-1', 'computer_observe')).error, undefined);
  host.privacy('source-0', false);
  const returned = await tool('source-0', 'computer_capture_screenshot', {}, { recovery_observation: true });
  assert.equal(returned.error, undefined);
  assert.equal(returned.safety.safe_to_send_to_model, true);
  await host.remove('source-0');
  assert.equal(pages[0].isClosed(), false, 'Removing an observation source never closes the personal page');
  const removed = await tool('source-0', 'browser_navigate', {url:origin});
  assert.equal(removed.error, 'TARGET_CONNECTION_REQUIRED');
  assert.deepEqual(removed.result, {action_executed:false});
  assert.equal((await tool('source-1', 'computer_observe')).error, undefined);
  host.privacy('source-1', true);
  const aliasedEndpoint = endpoint.replace('127.0.0.1', 'localhost');
  const aliasInventory = await host.publicInventory(aliasedEndpoint, [{ id: descriptors[1].tab, title: 'Private title', url: origin }]);
  assert.equal(aliasInventory[0].private, true, 'A second endpoint for the same native browser cannot reveal private target metadata');
  assert.equal(aliasInventory[0].title, '');
  assert.equal(aliasInventory[0].url, '');
  const extensionInventory = await host.publicInventory('extension:fixture', [{ id: '7', native_target_id: descriptors[1].tab, title: 'Private title', url: origin }]);
  assert.equal(extensionInventory[0].private, true, 'Extension inventory shares the native CDP privacy identity');
  assert.equal(extensionInventory[0].title, '');
  assert.equal((await tool('source-1', 'computer_observe')).error, 'TARGET_IN_USE');
  assert.ok((await tool('source-1', 'computer_capture_screenshot', {}, { user_control: true })).screenshot);
  assert.equal((await tool('source-1', 'computer_capture_screenshot', {}, { recovery_observation: true })).safety.safe_to_send_to_model, true);
  assert.equal((await tool('source-1', 'computer_observe')).error, 'TARGET_IN_USE', 'Only Runtime may release privacy after validating handback');
  host.privacy('source-1', false);
  assert.equal((await tool('source-1', 'computer_observe')).error, undefined);
  const directoryOwner = await context.browser().newBrowserCDPSession();
  const { targetId } = await directoryOwner.send('Target.createTarget', { url: 'about:blank', background: true });
  const { targetInfo } = await directoryOwner.send('Target.getTargetInfo', { targetId });
  await host.admit({ id: 'created-later', endpoint, tab: targetId, context: targetInfo.browserContextId || 'default' });
  assert.equal((await tool('created-later', 'computer_observe')).error, undefined, 'A Runtime-created tab can be admitted after the shared connection has started');
  await directoryOwner.detach();
});

test('missing sources return a confirmed pre-dispatch rejection', async () => {
  const host = await createComputerBrowserHost({});
  try {
    for (const tool_name of ['browser_navigate', 'computer.action', 'computer_observe']) {
      const result = await host.tool('missing-source', {id:'request',target_id:'missing-source',tool_name});
      assert.equal(result.error, 'TARGET_CONNECTION_REQUIRED');
      assert.deepEqual(result.result, {action_executed:false});
      assert.equal(result.id, 'request');
      assert.equal(result.target_id, 'missing-source');
      assert.equal(result.screenshot, undefined);
    }
  } finally { await host.close(); }
});

function pageAdmissionFixture(probe) {
  const browser = new EventEmitter();
  const context = new EventEmitter();
  const page = { context: () => context, isClosed: () => false };
  browser.contexts = () => [context];
  context.pages = () => [page];
  const targetInfo = { type: 'page', targetId: 'A', browserContextId: 'work' };
  browser.newBrowserCDPSession = async () => ({ send: async () => ({ targetInfo }), detach: async () => {} });
  context.newCDPSession = async () => ({ send: () => probe(targetInfo), detach: async () => {} });
  return { browser, context, page };
}

test('page admission recovers a transient identity probe without creating another page', async () => {
  let probes = 0;
  const { browser, context, page } = pageAdmissionFixture(targetInfo => {
    if (++probes === 1) throw new Error('temporary session failure');
    return { targetInfo };
  });
  assert.equal(await admittedPage(browser, 'A', 'work'), page);
  assert.equal(probes, 2);
  assert.equal(context.listenerCount('page'), 0);
  assert.equal(browser.listenerCount('disconnected'), 0);
});

test('a wrong browser context and a lost transport retire admission observers', async () => {
  let attempts = 0;
  const { browser, context } = pageAdmissionFixture(() => {
    attempts++;
    throw new Error('pending');
  });
  await assert.rejects(admittedPage(browser, 'A', 'other'), /BROWSER_SOURCE_IDENTITY_CHANGED/u);
  assert.equal(attempts, 0);
  const pending = admittedPage(browser, 'A', 'work');
  await new Promise(resolve => setImmediate(resolve));
  browser.emit('disconnected');
  await assert.rejects(pending, /BROWSER_SOURCE_DISCONNECTED/u);
  await new Promise(resolve => setTimeout(resolve, 130));
  assert.equal(attempts, 1);
  assert.equal(context.listenerCount('page'), 0);
  assert.equal(browser.listenerCount('disconnected'), 0);
});

test('a failed directory initialization releases the connection and allows a clean new admission', async t => {
  const connect = chromium.connectOverCDP;
  const host = await createComputerBrowserHost({});
  const sessions = [];
  t.after(async () => { chromium.connectOverCDP = connect; await host.close(); });
  chromium.connectOverCDP = async () => {
    const browser = new EventEmitter();
    browser.closed = false;
    browser.isConnected = () => !browser.closed;
    browser.newBrowserCDPSession = async () => { throw new Error('private debugger endpoint'); };
    browser.close = async () => { browser.closed = true; };
    sessions.push(browser);
    return browser;
  };
  const descriptor = { id: 'source', endpoint: 'fixture', tab: 'a'.repeat(32), context: 'work', managed: true };
  for (let i = 1; i <= 2; i++) {
    await assert.rejects(host.admit(descriptor), /BROWSER_SOURCE_INVENTORY_FAILED/u);
    assert.equal(sessions.length, i);
    assert.ok(sessions.every(browser => browser.closed));
  }
});
