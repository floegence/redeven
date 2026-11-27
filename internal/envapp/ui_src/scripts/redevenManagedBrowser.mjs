import process from 'node:process';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import readline from 'node:readline';

const profile = process.argv[2];
const emit = value => process.stdout.write(JSON.stringify(value) + '\n');
let browser;
let session;
const downloads = new Set();
// Private to this helper generation. Never reconstruct close authority from a
// target directory (which also contains user and restored pages).
const pendingPages = new Map();
const settled = new Map();

// Keep a guard in the exact initial document's isolated world. Navigation
// invalidates the object; a blank URL, title or an unchanged page count is not
// evidence that a document is still disposable.
async function armGuard(page, targetId) {
  const client = await page.context().newCDPSession(page);
  try {
    const { targetInfo } = await client.send('Target.getTargetInfo');
    if (targetInfo.targetId !== targetId || targetInfo.url !== 'about:blank') throw new Error('page changed');
    const { frameTree } = await client.send('Page.getFrameTree');
    const { executionContextId } = await client.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id });
    const { result } = await client.send('Runtime.evaluate', { contextId: executionContextId, expression: `(() => {
      let used = document.documentElement?.outerHTML !== '<html><head></head><body></body></html>';
      const changed = () => { used = true; };
      const observer = new MutationObserver(changed);
      observer.observe(document, {subtree:true, childList:true, attributes:true, characterData:true});
      const events = ['pointerdown','keydown','input','submit','pagehide','hashchange'];
      for (const name of events) addEventListener(name, changed, true);
      return discard => {
        const clean = !used && !observer.takeRecords().length && location.href === 'about:blank' &&
          history.length === 1 && !navigator.userActivation.hasBeenActive && !window.opener && frames.length === 0;
        observer.disconnect();
        for (const name of events) removeEventListener(name, changed, true);
        if (!discard || !clean) return false;
        window.close();
        return true;
      };
    })()` });
    if (!result.objectId) throw new Error('guard unavailable');
    return async discard => {
      try {
        const response = await client.send('Runtime.callFunctionOn', { objectId: result.objectId, functionDeclaration: 'function(discard){return this(discard)}', arguments: [{ value: discard }], returnByValue: true });
        return response.result.value === true;
      } finally { await client.detach().catch(() => {}); }
    };
  } catch (error) { await client.detach().catch(() => {}); throw error; }
}

async function settle(operation, discard, tabs) {
  const record = pendingPages.get(operation);
  if (!record) return settled.get(operation) ?? { disposition: 'unknown' };
  const { id, guard } = record;
  delete record.guard; // Consume close authority before any fallible exchange.
  const target = tabs.find(tab => tab.targetId === id);
  const safe = discard && !!target && !!guard && !record.used && !downloads.size && target.url === 'about:blank' && !target.openerId && !tabs.some(tab => tab.openerId === id);
  let disposition = target ? 'retained' : 'closed';
  if (guard) {
    // A lost document/session cannot authorize a close against its successor.
    let sent;
    try { sent = await guard(safe); } catch { sent = safe ? undefined : false; }
    if (safe && sent !== false) {
      disposition = 'unknown';
      for (let i = 0; i < 40; i++) {
        const snapshot = await session.send('Target.getTargets').catch(() => null);
        if (!snapshot) break;
        const { targetInfos } = snapshot;
        if (!targetInfos.some(tab => tab.targetId === id)) { disposition = 'closed'; break; }
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    }
  }
  const receipt = { disposition, tab: { id } };
  pendingPages.delete(operation);
  settled.set(operation, receipt);
  if (settled.size > 128) settled.delete(settled.keys().next().value);
  return receipt;
}
function classifyManagedBrowserLaunch(error) {
  const message = String(error?.message ?? '');
  if (error?.code === 'ERR_MODULE_NOT_FOUND' || /error while loading shared libraries|Host system is missing dependencies|cannot open shared object file/u.test(message)) return 'browser_dependency_missing';
  if (/No usable sandbox|Failed to move to new namespace|SUID sandbox helper|Running as root without --no-sandbox/u.test(message)) return 'browser_sandbox_unavailable';
  return 'browser_launch_failed';
}
try {
  const { chromium } = await import('playwright');
  if (!path.isAbsolute(profile)) throw new Error('invalid profile');
  const endpoint = process.argv[3];
  const address = new URL(endpoint);
  if (address.protocol !== 'http:' || address.hostname !== '127.0.0.1' || !address.port) throw new Error('invalid endpoint');
  browser = await chromium.connectOverCDP(endpoint, { timeout: 15000, noDefaults: true });
  // Decisions belong to the admitted source, including dialog replies.
  browser.contexts()[0].on('dialog', () => {});
  session = await browser.newBrowserCDPSession();
  session.on('Browser.downloadWillBegin', event => {
    downloads.add(event.guid);
    for (const record of pendingPages.values()) record.used = true;
  });
  session.on('Browser.downloadProgress', event => { if (event.state !== 'inProgress') downloads.delete(event.guid); });
  const downloadPath = path.join(profile, 'downloads');
  mkdirSync(downloadPath, { recursive: true, mode: 0o700 });
  // The Go Runtime owns the entire managed profile. Files have opaque unique
  // names and survive browser shutdown; user Chrome download policy is untouched.
  await session.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath, eventsEnabled: true });
  emit({ type: 'ready', protocol_version: 2, page_transactions: true, endpoint });
  for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (line.length > 8192) break;
    const message = JSON.parse(line);
    try {
      const { targetInfos } = await session.send('Target.getTargets');
      const tabs = targetInfos.filter(target => target.type === 'page');
      if (message.command === 'idle_status') emit({ id: message.id, idle: tabs.length === 0 && downloads.size === 0 && pendingPages.size === 0, pages: tabs.length, downloads: downloads.size, tabs: [] });
      else if (message.command === 'inventory') {
        const pending = new Set(Array.from(pendingPages.values(), page => page.id));
        emit({ id: message.id, tabs: tabs.filter(tab => !pending.has(tab.targetId)).map(tab => ({ id: tab.targetId, profile_id: tab.browserContextId || 'default', title: tab.title.slice(0, 512), url: tab.url, ...(tab.openerId ? { opener_tab_id: tab.openerId } : {}) })) });
      }
      else if (message.command === 'commit_page' || message.command === 'discard_page') {
        emit({ id: message.id, ...await settle(message.operation, message.command === 'discard_page', tabs) });
      }
      else if (message.command === 'page_status') {
        const receipt = settled.get(message.operation);
        if (receipt?.disposition === 'unknown' && !tabs.some(tab => tab.targetId === receipt.tab.id)) receipt.disposition = 'closed';
        emit({ id: message.id, ...(receipt ?? { disposition: 'unknown' }) });
      }
      else if (message.command === 'new_tab') {
        if (tabs.length >= 128) { emit({ id: message.id, error: 'PAGE_LIMIT' }); continue; }
        if (message.operation && (settled.has(message.operation) || pendingPages.has(message.operation) || pendingPages.size >= 32)) throw new Error('duplicate or pending page limit');
        const page = message.operation && browser.contexts()[0].waitForEvent('page', { timeout: 1500 }).catch(() => null);
        const { targetId } = await session.send('Target.createTarget', { url: 'about:blank', background: true });
        if (message.operation) {
          const record = { id: targetId, used: downloads.size > 0 };
          pendingPages.set(message.operation, record);
          const created = await page;
          if (created) record.guard = await armGuard(created, targetId).catch(() => undefined);
        }
        const { targetInfo } = await session.send('Target.getTargetInfo', { targetId });
        emit({ id: message.id, tab: { id: targetId, profile_id: targetInfo.browserContextId || 'default', title: '', url: 'about:blank' } });
      } else throw new Error('invalid command');
    } catch {
      const disconnected = !browser.isConnected();
      const record = pendingPages.get(message.operation);
      emit({ id: message.id, ...(message.command === 'new_tab' && record ? { tab: { id: record.id } } : {}), error: disconnected ? 'MANAGED_BROWSER_DISCONNECTED' : 'MANAGED_BROWSER_COMMAND_FAILED' });
      if (disconnected) break;
    }
  }
} catch (error) { emit({ type: 'ready', protocol_version: 2, error: 'TARGET_SETUP_REQUIRED', reason: classifyManagedBrowserLaunch(error) }); process.exitCode = 1; }
finally {
  // Only this Go-owned browser is closed; personal browser adapters only detach.
  if (session && browser?.isConnected()) await session.send('Browser.close').catch(() => {});
  await browser?.close();
}
