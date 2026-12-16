/* global HTMLSelectElement, HTMLInputElement, DataTransfer */
import { browserSource, browserSelection, browserEditCommand, browserClipboard, browserPaste, withDOM } from './computerBrowserDetails.mjs';
import { createHash } from 'node:crypto';
import { validateBrowserAction } from './computerBrowserArguments.mjs';
import { matchesViewport, documentHitPoint } from './computerBrowserFrame.mjs';
import { evaluate, protocolRead, domSnapshotValue, adapterFailure } from './computerBrowserEvaluation.mjs';

// Display budgets never define reference or collection identity.
const nameIdentity = text => createHash('sha256').update(text).digest('hex');
function boundedField(field, full) {
  const text = Array.from(full).slice(0, 2000).join('');
  return {[field]:text, ...(text !== full ? {[field+'_truncated']:true} : {})};
}

export const navigationURL = value => {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /\p{Cc}/u.test(value)) throw new Error('INVALID_REQUEST');
  let parsed;
  try { parsed = new URL(value.trim()); } catch { throw new Error('INVALID_REQUEST'); }
  return parsed;
};
export const redactedNavigationURL = value => {
  const parsed = new URL(value);
  parsed.username = ''; parsed.password = '';
  return parsed.href;
};

const navigationNetworkErrors = new Set([
  'ERR_TUNNEL_CONNECTION_FAILED', 'ERR_PROXY_CONNECTION_FAILED', 'ERR_CONNECTION_FAILED',
  'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_CLOSED',
  'ERR_NAME_NOT_RESOLVED', 'ERR_INTERNET_DISCONNECTED', 'ERR_NETWORK_CHANGED',
  'ERR_TIMED_OUT', 'ERR_CONNECTION_TIMED_OUT', 'ERR_EMPTY_RESPONSE',
  'ERR_TOO_MANY_REDIRECTS', 'ERR_CERT_AUTHORITY_INVALID', 'ERR_CERT_DATE_INVALID',
  'ERR_CERT_COMMON_NAME_INVALID', 'ERR_SSL_PROTOCOL_ERROR', 'ERR_ABORTED',
]);

// An acknowledged command can fail to load its destination. Only closed facts
// cross the tool boundary; Chromium error text may contain private details.
export class BrowserNavigationError extends Error {
  constructor(stage, reason) {
    super(stage === 'response' ? 'NAVIGATION_FAILED' : 'NAVIGATION_TIMEOUT');
    this.result = { action_executed: true, navigation_stage: stage };
    if (stage === 'response') {
      const code = reason.replace(/^net::/u, '');
      this.result.network_error = navigationNetworkErrors.has(code) ? code : 'NETWORK_ERROR';
    }
  }
}

// Typed evidence that a read sample lost its document or temporary candidate identity.
// Only explicit condition waits may resample; never inferred from error text.
export class BrowserObservationInvalidated extends Error {
  constructor(reason = 'document_changed', invalidation, protocolDiagnostic) { super('OBSERVATION_INVALIDATED'); this.observationReason = reason; this.invalidation = invalidation; this.protocolDiagnostic = protocolDiagnostic; }
}

// Sensitive-field transitions are observed in a CDP isolated world, including
// fields that appear and disappear during one action. Incidental user input is
// not a Flower pause request; explicit control remains owned by the Runtime.
const privacyObserverSource = `(() => {
  if (globalThis.__flowerPrivacyObserver) return;
  let observing = true, secretChanged = false;
  const roots = new WeakSet();
  const secret = node => node?.nodeType === 1 && node.matches('input[type="password"],input[autocomplete~="one-time-code"]');
  const scan = node => {
    if (secret(node) && (!node.isConnected || node.getClientRects().length)) secretChanged = true;
    for (const element of node?.querySelectorAll?.('*') || []) {
      if (secret(element) && (!element.isConnected || element.getClientRects().length)) secretChanged = true;
      if (element.shadowRoot) { watch(element.shadowRoot); scan(element.shadowRoot); }
    }
    if (node?.shadowRoot) { watch(node.shadowRoot); scan(node.shadowRoot); }
  };
  const mutations = records => {
    if (!observing) return;
    for (const record of records) {
      if (record.type === 'attributes') {
        if (secret(record.target) || (record.attributeName === 'type' && record.oldValue === 'password')
          || (record.attributeName === 'autocomplete' && (record.oldValue || '').split(/\\s+/u).includes('one-time-code'))) secretChanged = true;
      } else for (const node of [...record.addedNodes, ...record.removedNodes]) scan(node);
    }
  };
  const observer = new MutationObserver(mutations);
  const watch = root => { if (!roots.has(root)) { roots.add(root); observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['type','autocomplete'], attributeOldValue: true }); } };
  watch(document);
  const guard = {
    begin() {
      observing = false; observer.takeRecords(); secretChanged = false;
      // Subscribe to existing open shadow roots without treating their stable
      // hidden sign-in fields as a new sensitive transition.
      scan(document); secretChanged = false; observing = true;
    },
    secretChanged() { mutations(observer.takeRecords()); return secretChanged; },
  };
  Object.defineProperty(globalThis, '__flowerPrivacyObserver', { value: guard });

})();`;

// Trusted page operations shared by managed Chromium and the Chrome extension.
// Only this module speaks CDP. Guest scripts receive selectors and JSON facts.
export class BrowserComputerPage {
  constructor(transport, { allowedOrigins = [], responseDownloads } = {}) {
    this.transport = transport;
    this.responseDownloads = responseDownloads;
    this.allowedOrigins = new Set(allowedOrigins);
    this.allowedNavigationURLs = new Set();
    this.fullAccess = false;
    this.references = new Map();
    this.revision = 0;
    this.prefix = crypto.randomUUID();
    this.listeners = new Set();
    this.sessions = new Map();
    this.sessionDisposers = new Map();
    this.requiredOrigin = undefined;
    this.requiredURL = undefined;
    this.openedPages = [];
    this.downloads = new Map();
    this.downloadSequence = 0;
    this.downloadCursors = new Map();
    this.guardFailure = false;
    this.privateInput = false;
    this.userBrowsing = false;
    this.observedFrames = new Map();
    this.stopped = false;
    this.operationCancelled = false;
    this.invalid = false;
    this.heldInput = new Map();
    this.effectCount = 0;
    this.preparationCount = 0;
    this.inputPosted = 0;
    this.inputAcknowledged = 0;
    this.uncertainEffect = false;
    this.focusedSessions = new Set();

  }

  allowsURL(value) {
    let parsed;
    try { parsed = new URL(value); } catch { return false; }
    const normalized = redactedNavigationURL(parsed.href);
    if (this.fullAccess) return true;
    // Opaque origins (data/about and browser pages) have no meaningful origin
    // grant. A temporary approval therefore matches the exact destination.
    if (this.allowedNavigationURLs.has(normalized)) return true;
    return this.allowedOrigins.has(parsed.origin) && parsed.origin !== 'null';
  }
  allowsOrigin(origin) { return this.fullAccess || (origin !== 'null' && this.allowedOrigins.has(origin)); }

  invalidate(frameIDs, event = 'document_inventory') {
    this.revision++;
    this.hidePointer();
    this.preview = undefined;
    if (frameIDs === undefined) { for (const record of this.observedFrames.values()) record.invalidation = {frame_id:record.frame.id,event}; this.observedFrames.clear(); }
    else {
      const removed = new Set(frameIDs);
      // Reuse the observation inventory for frame ancestry and document
      // identity. Child replacement does not revoke unchanged parent refs.
      for (let size = -1; size !== removed.size;) {
        size = removed.size;
        for (const [id, record] of this.observedFrames) if (removed.has(record.frame.parentId)) removed.add(id);
      }
      for (const id of removed) { const record=this.observedFrames.get(id); if(record)record.invalidation={frame_id:id,event}; this.observedFrames.delete(id); }
    }
    this.changed();
  }
  invalidateSession(session, event) {
    this.invalidate([...this.observedFrames].filter(([,record]) => record.session === session).map(([id]) => id), event);
  }
  changed() { for (const listener of this.listeners) listener(); }
  close() { this.invalid = true; this.invalidate(); }
  cancel(internal = false) {
    if (internal) this.operationCancelled = true;
    else this.stopped = true;
    this.invalidate();
  }
  finishCancellation() { this.operationCancelled = false; }
  handback() { this.openedPages = []; this.stopped = false; this.requiredOrigin = undefined; this.invalidate(); }

  async initialize() { await this.initializeSession(this.transport); }

  async initializeSession(session) {
    if (this.sessions.has(session)) return this.sessions.get(session);
    const listeners = [];
    const listen = (event, listener) => {
      session.on(event, listener);
      listeners.push(() => session.off(event, listener));
    };
    this.sessionDisposers.set(session, () => { for (const dispose of listeners) dispose(); });
    const ready = (async () => {
      listen('Page.frameAttached', event => this.invalidate([event.frameId], 'Page.frameAttached'));
      listen('Page.frameDetached', event => this.invalidate([event.frameId], 'Page.frameDetached'));
      listen('Page.frameNavigated', event => this.invalidate(event.frame.parentId ? [event.frame.id] : session === this.transport ? undefined : [event.frame.id], 'Page.frameNavigated'));
      listen('Page.navigatedWithinDocument', event=>{
        const record=this.observedFrames.get(event.frameId);
        if(record){record.route=(record.route??0)+1;record.frame={...record.frame,url:event.url};}
        this.changed();
      });
      listen('DOM.documentUpdated', () => this.invalidateSession(session, 'DOM.documentUpdated'));
      for (const event of ['DOM.childNodeRemoved', 'DOM.attributeModified', 'DOM.childNodeInserted', 'Accessibility.nodesUpdated', 'Page.lifecycleEvent']) listen(event, () => this.changed());
      listen('Page.windowOpen', event => {
        // Opening a page completes an action; choosing that page is the
        // agent's next decision. It does not grant control or require a user.
        if (this.openedPages.length < 16) { try { this.openedPages.push({ url: redactedNavigationURL(event.url) }); } catch { this.openedPages.push({ url: '' }); } }
        this.invalidate();
      });
      // Captured downloads already have SourceDownload identities and content.
      // Native notifications must not create a second record for the same Blob.
      if (!this.responseDownloads) {
        listen('Page.downloadWillBegin', event => {
          this.recordDownload({ id: event.guid, filename: String(event.suggestedFilename || '').slice(0, 512), state: 'in_progress' });
        });
        listen('Page.downloadProgress', event => {
          const download = this.downloads.get(event.guid);
          if (!download || !['inProgress','completed','canceled'].includes(event.state)) return;
          download.received_bytes = event.receivedBytes;
          if (event.state === 'completed' && this.transport.resolveDownload) {
            void this.transport.resolveDownload(event.guid).then(facts => Object.assign(download, facts, { state: 'completed' }),
              () => { download.state = 'unavailable'; }).finally(() => this.changed());
          } else { download.state = event.state === 'inProgress' ? 'in_progress' : event.state; this.changed(); }
        });
      }
      listen('Fetch.requestPaused', event => {
        void (async () => {
          if (event.responseStatusCode !== undefined) {
            if (!this.responseDownloads?.handle(session, event)) await session.send('Fetch.continueRequest', { requestId: event.requestId });
            return;
          }
          let allowed = this.userBrowsing || this.privateInput;
          try { const url = new URL(event.request.url); allowed ||= this.allowsURL(url.href) || (this.requiredURL && url.href === 'chrome-error://chromewebdata/'); }
          catch { /* Unsupported navigation has no ambient authority. */ }
          if (allowed) await session.send('Fetch.continueRequest', { requestId: event.requestId });
          else {
            this.requiredURL ||= redactedNavigationURL(event.request.url);
            this.invalidate();
            await session.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
          }
        })().catch(() => {
          if (!this.sessions.has(session)) return;
          this.guardFailure = true; this.invalidate();
        });
      });
      await session.send('Page.enable');
      await session.send('Runtime.enable');
      await session.send('DOM.enable');
      await session.send('Accessibility.enable');
      await session.send('Page.setLifecycleEventsEnabled', { enabled: true });
      await session.send('Page.addScriptToEvaluateOnNewDocument', { source: privacyObserverSource, worldName: 'flower-observation' });
      await session.send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Request' }, ...(this.responseDownloads ? [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Response' }] : [])] });
    })();
    this.sessions.set(session, ready);
    return ready;
  }

  releaseSession(session) {
    this.sessionDisposers.get(session)?.();
    this.sessionDisposers.delete(session);
    this.sessions.delete(session);
    this.focusedSessions.delete(session);
    this.invalidateSession(session);
  }

  async preparePage() {
    // Chromium virtual focus enables editing without selecting the physical
    // tab. Native popup behavior remains intact, including WindowProxy/forms.
    if (this.focusedSessions.has(this.transport) === this.privateInput) {
      await this.transport.send('Emulation.setFocusEmulationEnabled', { enabled: !this.privateInput });
      if (this.privateInput) this.focusedSessions.delete(this.transport);
      else this.focusedSessions.add(this.transport);
    }
  }

  async releasePage() {
    await Promise.allSettled([...this.focusedSessions].map(session => session.send('Emulation.setFocusEmulationEnabled', { enabled: false })));
    this.focusedSessions.clear();
  }

  async frames() {
    if (this.invalid) throw new Error('TARGET_CONNECTION_REQUIRED');
    const sessions = this.transport.frameSessions ? await this.transport.frameSessions() : [this.transport];
    const result = [];
    const seen = new Set();
    for (const session of sessions) await this.initializeSession(session);
    const inventoryRevision = this.revision;
    for (const session of sessions) {
      const { frameTree } = await session.send('Page.getFrameTree');
      // A successful inventory cannot reinstall a document already retired by
      // a lifecycle event. Unknown protocol failures remain unknown failures.
      if (inventoryRevision !== this.revision) throw new BrowserObservationInvalidated('document_changed', {event:'document_inventory'});
      const walk = (tree) => {
        if (!seen.has(tree.frame.id)) { seen.add(tree.frame.id); result.push({ session, frame: tree.frame }); }
        for (const child of tree.childFrames || []) walk(child);
      };
      walk(frameTree);
    }
    for (const frame of result) {
      const previous = this.observedFrames.get(frame.frame.id);
      if (previous?.ready && previous.session === frame.session && previous.frame.loaderId === frame.frame.loaderId) { frame.document = previous; continue; }
      if (previous) this.invalidate([frame.frame.id]);
      const record = {...frame, revision:this.revision, ready:false};
      this.observedFrames.set(frame.frame.id,record);
      frame.document = record;
      try {
        await this.readFrame(frame, async () => {
          const {executionContextId} = await protocolRead(frame.session, 'Page.createIsolatedWorld', {frameId:frame.frame.id,worldName:'flower-observation'}, value=>Number.isInteger(value?.executionContextId));
          await evaluate(frame.session,'Runtime.evaluate',{contextId:executionContextId,expression:privacyObserverSource},value=>value===undefined);
        });
        if(record.invalidation)throw new BrowserObservationInvalidated('document_changed',record.invalidation);
        record.ready = true;
      } catch(error) { if(this.observedFrames.get(frame.frame.id)===record)this.observedFrames.delete(frame.frame.id); throw error; }
    }
    return result;
  }

  // Only a lifecycle change of the exact document being read classifies a
  // protocol failure as invalidation. Unrelated frame churn is not evidence.
  async readFrame(frame, read) {
    // Keep the enumerated document, including its retirement evidence. Looking
    // it up again after detach loses the exact event or binds a replacement.
    const record=frame.document ?? this.observedFrames.get(frame.frame.id);
    const check = () => { if(record?.invalidation) throw new BrowserObservationInvalidated('document_changed',record.invalidation); };
    check();
    try {
      const value = await read();
      check();
      return value;
    } catch(error) {
      if(record?.invalidation && error.protocolDiagnostic?.phase==='protocol')
        throw new BrowserObservationInvalidated('document_changed',record.invalidation,error.protocolDiagnostic);
      throw error;
    }
  }
  async inFrame(frame, expression, accepts) {
    return this.readFrame(frame,async()=>{
      const {executionContextId}=await protocolRead(frame.session,'Page.createIsolatedWorld',{frameId:frame.frame.id,worldName:'flower-observation'},value=>Number.isInteger(value?.executionContextId));
      return evaluate(frame.session,'Runtime.evaluate',{contextId:executionContextId,expression,returnByValue:true},accepts);
    });
  }

  async beginObservation() {
    for (const frame of await this.frames()) await this.inFrame(frame, 'globalThis.__flowerPrivacyObserver.begin()', value => value === undefined);
  }

  async safety({ authorizedNavigation = false } = {}) {
    if (this.operationCancelled) throw new Error('BROWSER_TOOL_CANCELLED');
    const revision = this.revision;
    const reasons = new Set();
    const checkedSessions = new Set();
    let requiredOrigin = this.requiredOrigin;
    let scanFailure;
    if (this.guardFailure) throw new Error('TARGET_CONNECTION_REQUIRED');
    if (requiredOrigin) reasons.add('site_permission');
    if (this.stopped) reasons.add('user_control');
    const frames = await this.frames();
    for (const frame of frames) {
      // Chromium's error document has an opaque origin. Its failed URL remains
      // the permission boundary; the internal page does not grant any origin.
      try {
        // Initial child-frame metadata may contain an empty URL. Read the
        // actual document in that exact frame; never invent its origin or
        // skip its content/privacy scan. Existing revision checks bind it.
        const url = frame.frame.url === ''
          ? await this.inFrame(frame, 'document.URL', value => typeof value === 'string' && URL.canParse(value))
          : frame.frame.url === 'chrome-error://chromewebdata/' && frame.frame.unreachableUrl
            ? frame.frame.unreachableUrl : frame.frame.url;
        if (!authorizedNavigation && url !== 'about:blank' && !url.startsWith('about:srcdoc') && !this.allowsURL(url)) {
          if (new URL(url).origin === 'null') { this.requiredURL = redactedNavigationURL(url); throw new Error('TARGET_PERMISSION_REQUIRED'); }
          reasons.add('site_permission'); requiredOrigin ||= new URL(url).origin;
        }
      } catch (error) { if (error.message === 'TARGET_PERMISSION_REQUIRED') throw error; scanFailure ||= error; }
      try {
        if (!checkedSessions.has(frame.session)) {
          checkedSessions.add(frame.session);
          // DOMSnapshot includes closed shadow roots, which isolated-world
          // querySelector cannot inspect. Keep only classifications; attribute
          // values and input contents never cross the tool boundary.
          const snapshot = await protocolRead(frame.session, 'DOMSnapshot.captureSnapshot', { computedStyles: [] }, domSnapshotValue);
          for (const document of snapshot.documents) {
            for (const index of document.layout.nodeIndex) {
              if (snapshot.strings[document.nodes.nodeName[index]] !== 'INPUT') continue;
              const raw = document.nodes.attributes[index] || [];
              const attributes = new Map();
              for (let i = 0; i < raw.length; i += 2) attributes.set(snapshot.strings[raw[i]], snapshot.strings[raw[i + 1]]);
              if ((attributes.get('type') || '').toLowerCase() === 'password') { reasons.add('secret_input'); }
              if ((attributes.get('autocomplete') || '').toLowerCase().split(/\s+/u).includes('one-time-code')) { reasons.add('otp'); reasons.add('secret_input'); }
            }
          }
        }
        const found = await this.inFrame(frame, `(() => {
          const roots = [document];
          for (let i = 0; i < roots.length; i++) for (const element of roots[i].querySelectorAll('*')) if (element.shadowRoot) roots.push(element.shadowRoot);
          const inputs = roots.flatMap(root => [...root.querySelectorAll('input')]).filter(x => x.getClientRects().length);
          const reasons = [];
          if (globalThis.__flowerPrivacyObserver.secretChanged()) reasons.push('secret_input');
          if (inputs.some(x => x.type === 'password')) reasons.push('secret_input');
          if (inputs.some(x => (x.autocomplete || '').split(/\\s+/u).includes('one-time-code'))) reasons.push('otp', 'secret_input');
          return reasons;
        })()`, value => Array.isArray(value) && value.every(reason => ['secret_input', 'otp'].includes(reason)));
        for (const reason of found) reasons.add(reason);
      } catch (error) {
        // A destroyed document makes its privacy scan obsolete. The caller
        // must discard all observations; it must not turn navigation into a
        // secret-input handoff or retry the action that already completed.
        scanFailure ||= error;
      }
    }
    if (this.guardFailure) throw new Error('TARGET_CONNECTION_REQUIRED');
    if (this.requiredOrigin) { reasons.add('site_permission'); requiredOrigin = this.requiredOrigin; }
    if (this.stopped) reasons.add('user_control');
    if (!reasons.size && scanFailure instanceof BrowserObservationInvalidated) { scanFailure.observationStage='safety_scan'; scanFailure.invalidation={...scanFailure.invalidation,scope:'safety'}; throw scanFailure; }
    if (!reasons.size && scanFailure) throw Object.assign(new Error('TARGET_OBSERVATION_UNAVAILABLE'), {protocolDiagnostic:scanFailure.protocolDiagnostic});
    if (!reasons.size && revision !== this.revision) throw Object.assign(new BrowserObservationInvalidated('document_changed',{scope:'safety',event:'document_inventory'}),{observationStage:'safety_scan'});
    return { level: reasons.size ? 'takeover' : 'routine', reason_codes: [...reasons], safe_to_capture: !reasons.size, safe_to_send_to_model: !reasons.size, ...(requiredOrigin ? { required_origin: requiredOrigin } : {}) };
  }

  observationIdentity(rootRef) {
    if (!rootRef) return {revision:this.revision,documents:new Map(this.observedFrames),routes:new Map([...this.observedFrames].map(([id,r])=>[id,r.route??0]))};
    const entry = this.references.get(rootRef);
    if (!entry) throw this.referenceUnavailable();
    if (this.observedFrames.get(entry.frame.frame.id) !== entry.document) throw new Error('STALE_REFERENCE');
    const documents = new Map();
    let document = entry.document;
    while (document && !documents.has(document.frame.id)) {
      documents.set(document.frame.id,document);
      document = this.observedFrames.get(document.frame.parentId);
    }
    // Keep the top-level document in the identity of child-scoped reads.
    for (const [id, record] of this.observedFrames) if (record.session === this.transport && !record.frame.parentId) documents.set(id,record);
    return {documents,routes:new Map([...documents].map(([id,r])=>[id,r.route??0]))};
  }
  identityCurrent(identity) {
    return (identity.revision===undefined || identity.revision===this.revision) && [...identity.documents??[]].every(([id,record])=>this.observedFrames.get(id)===record);
  }

  scopeIdentity(identity, frameID) {
    const documents=new Map();
    let record=identity.documents.get(frameID);
    if(!record)throw this.identityFailure(identity);
    while(record&&!documents.has(record.frame.id)) {
      documents.set(record.frame.id,record);
      record=identity.documents.get(record.frame.parentId);
    }
    identity.documents=documents;
    identity.routes=new Map([...identity.routes].filter(([id])=>documents.has(id)));
    delete identity.revision;
  }
  identityFailure(identity) {
    const changed=[...identity.documents??[]].find(([,record])=>record.invalidation);
    return new BrowserObservationInvalidated('document_changed',{scope:'content',...(changed?changed[1].invalidation:{event:'document_inventory'})});
  }
  checkRoutes(identity) {
    for(const [id,route] of identity.routes??[])if((this.observedFrames.get(id)?.route??0)!==route)
      throw new BrowserObservationInvalidated('document_changed',{scope:'content',frame_id:id,event:'Page.navigatedWithinDocument'});
  }

  async observe({ limit = 200, root_ref } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('INVALID_REQUEST');
    const root = root_ref ? await this.resolve({ ref: root_ref }) : undefined;
    const nodes = [];
    let total = 0;
    const layoutBySession = new Map();
    for (const frame of await this.frames()) {
      if (root && root.frame.frame.id !== frame.frame.id) continue;
      if (!layoutBySession.has(frame.session)) layoutBySession.set(frame.session, protocolRead(frame.session, 'DOMSnapshot.captureSnapshot', { computedStyles: [] }, domSnapshotValue));
      const documentIdentity = this.observedFrames.get(frame.frame.id);
      if (!documentIdentity) throw new BrowserObservationInvalidated();
      const [snapshot, layout] = await Promise.all([
        frame.session.send('Accessibility.getFullAXTree', { frameId: frame.frame.id }),
        layoutBySession.get(frame.session),
      ]);
      if (this.observedFrames.get(frame.frame.id) !== documentIdentity) throw new BrowserObservationInvalidated();
      const document = layout.documents.find(document => layout.strings[document.frameId] === frame.frame.id);
      const boundsByNode = new Map();
      for (let index = 0; Number.isFinite(document?.scrollOffsetX) && Number.isFinite(document?.scrollOffsetY) && index < document.layout.nodeIndex.length; index++) {
        const nodeIndex = document.layout.nodeIndex[index];
        const [x, y, width, height] = document.layout.bounds[index];
        boundsByNode.set(document.nodes.backendNodeId[nodeIndex], { x: x - document.scrollOffsetX, y: y - document.scrollOffsetY, width, height });
      }
      const source = new Map(snapshot.nodes.map(node => [node.nodeId, node]));
      const allowed = root ? new Set() : undefined;
      const include = (id) => { if (allowed.has(id)) return; allowed.add(id); for (const child of source.get(id)?.childIds || []) include(child); };
      if (root) include(root.axNodeId);
      const represented = new Map();
      const backendRefs = new Map();
      const frameNodes = [];
      // AX order is not guaranteed to be parent-first. Traverse explicitly so
      // a bounded snapshot always contains every represented parent.
      const seen = new Set();
      const pending = snapshot.nodes.filter(node => root ? node.nodeId === root.axNodeId : !source.has(node.parentId)).map(node => node.nodeId).reverse();
      while (pending.length) {
        const node = source.get(pending.pop());
        if (!node || seen.has(node.nodeId)) continue;
        seen.add(node.nodeId);
        pending.push(...(node.childIds || []).slice().reverse());
        if (node.ignored || !node.backendDOMNodeId || (allowed && !allowed.has(node.nodeId))) continue;
        const role = node.role?.value || 'unknown';
        if (['none', 'InlineTextBox'].includes(role)) continue;
        total++;
        if (nodes.length >= limit) continue;
        const states = {};
        for (const property of node.properties || []) {
          if (!['disabled', 'focused', 'checked', 'selected', 'expanded', 'readonly', 'required', 'invalid', 'busy', 'focusable', 'multiline', 'modal'].includes(property.name)) continue;
          const value = property.value?.value;
          if (['mixed', 'grammar', 'spelling'].includes(value)) states[property.name] = value;
          else if ([true, false, 0, 1, 'true', 'false'].includes(value)) states[property.name] = value === true || value === 1 || value === 'true';
        }
        const entry = this.rememberNode(frame, node);
        const ref = entry.ref;
        const actions = ['read'];
        // AX roles do not enumerate browser input support. Generic pointer
        // and editing operations are discovered through target capabilities.
        const output = { ref, child_refs: [], role, platform_role: role, ...this.sourceIdentity(entry), ...boundedField('name', node.name?.value || ''), states, actions, actions_scope:'declared_only' };
        if (node.description?.value) Object.assign(output, boundedField('description', node.description.value));
        if (node.value?.value !== undefined) Object.assign(output, boundedField('value', String(node.value.value)));
        if (boundsByNode.has(node.backendDOMNodeId)) output.bounds = boundsByNode.get(node.backendDOMNodeId);
        represented.set(node.nodeId, output);
        backendRefs.set(node.backendDOMNodeId, ref);
        frameNodes.push(node);
        nodes.push(output);
      }
      // Missing descendants are truncation, never evidence of an empty row.
      for (const node of snapshot.nodes) {
        if (represented.has(node.nodeId) || node.ignored || !node.backendDOMNodeId || ['none', 'InlineTextBox'].includes(node.role?.value)) continue;
        let parent = source.get(node.parentId);
        const visited = new Set();
        while (parent && !visited.has(parent.nodeId)) {
          visited.add(parent.nodeId);
          if (represented.has(parent.nodeId)) { represented.get(parent.nodeId).children_truncated = true; break; }
          parent = source.get(parent.parentId);
        }
      }
      for (const node of frameNodes) {
        const output = represented.get(node.nodeId);
        let parent = source.get(node.parentId);
        const ancestors = new Set();
        while (parent && !represented.has(parent.nodeId) && !ancestors.has(parent.nodeId)) { ancestors.add(parent.nodeId); parent = source.get(parent.parentId); }
        const parentOutput = parent && represented.get(parent.nodeId);
        if (parentOutput) { output.parent_ref = parentOutput.ref; parentOutput.child_refs.push(output.ref); }
        const relations = {};
        for (const property of node.properties || []) {
          const name = { labelledby: 'labelled_by', describedby: 'described_by', controls: 'controls', details: 'details', errormessage: 'error_message', activedescendant: 'active_descendant' }[property.name];
          if (!name) continue;
          const refs = [...new Set((property.value?.relatedNodes || []).map(related => backendRefs.get(related.backendDOMNodeId)).filter(Boolean))].slice(0, 64);
          if (refs.length) relations[name] = refs;
        }
        if (Object.keys(relations).length) output.relations = relations;
      }
    }
    return { semantic_schema_version: 2, document_id: `${this.prefix}:${this.revision}`, nodes, truncated: total > nodes.length, total, execution_mode: 'background' };
  }

  sourceIdentity(entry) {
    return {frame_id:entry.frame.frame.id, frame_document_id:`${this.prefix}:${entry.frame.frame.id}:${entry.document.revision}`};
  }

  retainReference(entry) {
    // Access order is mechanical retention, never target substitution.
    this.references.delete(entry.ref);
    if (this.references.size >= 2000) this.references.delete(this.references.keys().next().value);
    this.references.set(entry.ref, entry);
    return entry;
  }

  referenceUnavailable() {
    return Object.assign(new Error('TARGET_OBSERVATION_UNAVAILABLE'), {observationStage:'semantic_read',observationReason:'reference_not_retained'});
  }

  rememberNode(frame, node, retain = true) {
    // Opaque refs stay in the existing controller/document reference table.
    const document = this.observedFrames.get(frame.frame.id);
    if (!document || document.session !== frame.session) throw new Error('STALE_REFERENCE');
    const fullNameIdentity = nameIdentity(node.name?.value || '');
    const identity = [this.prefix,document.revision,frame.frame.id,node.backendDOMNodeId,node.role?.value || 'unknown',fullNameIdentity];
    const ref = 'r'+createHash('sha256').update(JSON.stringify(identity)).digest('base64url').slice(0,16);
    const existing = this.references.get(ref);
    if (existing && (existing.document !== document || existing.backendNodeId!==node.backendDOMNodeId)) throw new Error('TARGET_OBSERVATION_UNAVAILABLE');
    const entry = { ref, frame, document, backendNodeId: node.backendDOMNodeId, axNodeId: node.nodeId, role: node.role?.value || 'unknown', ...boundedField('name', node.name?.value || ''), nameIdentity: fullNameIdentity };
    if (!retain) return entry;
    return this.retainReference(entry);
  }

  rememberDOMNode(frame,node) {
    const document=this.observedFrames.get(frame.frame.id);
    if(!document||!node.backendNodeId)throw new Error('STALE_REFERENCE');
    const ref='d'+createHash('sha256').update(JSON.stringify([this.prefix,document.revision,frame.frame.id,node.backendNodeId,node.nodeType,node.nodeName])).digest('base64url').slice(0,16);
    const entry={ref,frame,document,backendNodeId:node.backendNodeId,nodeType:node.nodeType,nodeName:node.nodeName,role:'other',sourceDOM:true};
    return this.retainReference(entry);
  }

  rememberAXSource(frame,node,anchor) {
    const document=this.observedFrames.get(frame.frame.id);
    if(!document||document.session!==frame.session||!node.nodeId)throw new Error('STALE_REFERENCE');
    const ref='a'+createHash('sha256').update(JSON.stringify([this.prefix,document.revision,frame.frame.id,node.nodeId])).digest('base64url').slice(0,16);
    const entry={ref,frame,document,sourceAX:true,axNodeId:node.nodeId,parentAXNodeId:node.parentId,
      backendNodeId:node.backendDOMNodeId,privacyBackendNodeId:node.backendDOMNodeId??anchor.privacyBackendNodeId??anchor.backendNodeId};
    return this.retainReference(entry);
  }

  async readAXSource(entry) {
    let nodes;
    if(entry.backendNodeId)({nodes}=await entry.frame.session.send('Accessibility.getPartialAXTree',{backendNodeId:entry.backendNodeId,fetchRelatives:true}));
    else if(entry.parentAXNodeId)({nodes}=await entry.frame.session.send('Accessibility.getChildAXNodes',{id:entry.parentAXNodeId,frameId:entry.frame.frame.id}));
    else throw new Error('TARGET_CAPABILITY_UNAVAILABLE');
    const node=nodes.find(n=>n.nodeId===entry.axNodeId);
    if(!node||entry.document!==this.observedFrames.get(entry.frame.frame.id))throw new Error('STALE_REFERENCE');
    return {node,nodes};
  }

  async resolve(selector, collect = false, sample = false, source = false) {
    if (!selector || typeof selector !== 'object' || Object.keys(selector).some(key => !['ref', 'role', 'roles', 'name', 'exact', 'root_ref'].includes(key))) throw new Error('INVALID_REQUEST');
    let entry, root;
    const matches = [];
    if (typeof selector.ref === 'string') {
      entry = this.references.get(selector.ref);
      if (!entry) throw this.referenceUnavailable();
      if (entry.document !== this.observedFrames.get(entry.frame.frame.id)) throw new Error('STALE_REFERENCE');
      if (selector.name !== undefined && typeof selector.name === 'string' && selector.exact === true && entry.nameIdentity !== nameIdentity(selector.name)) throw new Error('STALE_REFERENCE');
    } else {
      const roles = selector.roles || [selector.role];
      if (!Array.isArray(roles) || !roles.length || roles.some(role => typeof role !== 'string')) throw new Error('INVALID_REQUEST');
      const exact = selector.exact === true;
      const wantedName = selector.name;
      if (wantedName !== undefined && typeof wantedName !== 'string') throw new Error('INVALID_REQUEST');
      root = selector.root_ref ? await this.resolve({ ref: selector.root_ref }) : undefined;
      const revision = this.revision;
      // Resolution uses authoritative AX input independently of presentation.
      // A duplicate outside the model's bounded observation still fails closed.
      for (const frame of await this.frames()) {
        if (root && root.frame.frame.id !== frame.frame.id) continue;
        const { nodes } = await frame.session.send('Accessibility.getFullAXTree', { frameId: frame.frame.id });
        if (revision !== this.revision) throw new BrowserObservationInvalidated();
        const source = new Map(nodes.map(node => [node.nodeId, node]));
        let allowed;
        if (root) {
          allowed = new Set();
          const pending = [root.axNodeId];
          while (pending.length) {
            const id = pending.pop();
            if (allowed.has(id)) continue;
            allowed.add(id); pending.push(...(source.get(id)?.childIds || []));
          }
        }
        // CDP's flat array is not reading order. Follow only source child edges;
        // ignored ancestors still carry the order of their exposed descendants.
        const pending = nodes.filter(node => !source.has(node.parentId)).map(node=>node.nodeId).reverse();
        const visited = new Set();
        while (pending.length) {
          const node=source.get(pending.pop());
          if(!node||visited.has(node.nodeId))continue;
          visited.add(node.nodeId);
          pending.push(...(node.childIds||[]).slice().reverse());
          if (node.ignored || !node.backendDOMNodeId || (allowed && !allowed.has(node.nodeId))) continue;
          const role = node.role?.value || '';
          const name = node.name?.value || '';
          if (!roles.some(wanted => wanted.toLowerCase() === role.toLowerCase())
            || (wantedName !== undefined && !(exact ? name === wantedName : name.toLocaleLowerCase().includes(wantedName.toLocaleLowerCase())))) continue;
          if (entry && !collect) throw new Error('AMBIGUOUS_ELEMENT');
          entry = this.rememberNode(frame, node, !collect);
          matches.push(entry);
        }
      }
      if (revision !== this.revision) throw new BrowserObservationInvalidated();
      if (sample && root) await this.resolve({ref:selector.root_ref});
      if (collect) return matches;
      if (!entry) throw new Error('ELEMENT_NOT_FOUND');
    }
    if(entry.sourceAX){
      if(!source)throw new Error('TARGET_CAPABILITY_UNAVAILABLE');
      await this.readAXSource(entry);
    }else await this.validateIdentity(entry, sample && typeof selector.ref !== 'string');
    if (sample && root) await this.resolve({ref:selector.root_ref});
    if (this.references.has(entry.ref)) this.retainReference(entry);
    return collect ? [entry] : entry;
  }

  async validateIdentity(entry, transient = false) {
    if(entry.sourceDOM){
      const {node}=await entry.frame.session.send('DOM.describeNode',{backendNodeId:entry.backendNodeId});
      if(!node||node.backendNodeId!==entry.backendNodeId||node.nodeName!==entry.nodeName||entry.document!==this.observedFrames.get(entry.frame.frame.id))throw new Error('STALE_REFERENCE');
      const connected=await withDOM(this,entry,function(){return this.isConnected;});
      if(!connected)throw new Error('STALE_REFERENCE');
      return entry;
    }
    let node, nodes, current;
    try {
      ({ node } = await entry.frame.session.send('DOM.describeNode', { backendNodeId: entry.backendNodeId }));
      ({ nodes } = await entry.frame.session.send('Accessibility.getPartialAXTree', { backendNodeId: entry.backendNodeId, fetchRelatives: false }));
      if (!node || !Number.isInteger(node.nodeType) || !node.nodeName || node.backendNodeId !== entry.backendNodeId
        || !Array.isArray(nodes) || nodes.some(value => !value || typeof value.nodeId !== 'string' || typeof value.ignored !== 'boolean')) throw new Error('INVALID_OBSERVATION');
      current = nodes.find(value => value.backendDOMNodeId === entry.backendNodeId);
      if (current && !current.ignored && (typeof current.role?.value !== 'string'
        || (current.name !== undefined && typeof current.name.value !== 'string'))) throw new Error('INVALID_OBSERVATION');
    } catch (error) {
      // Failure to read identity is not evidence that identity changed. Keep
      // the observed reference, but never authorize input without revalidation.
      throw Object.assign(new Error('TARGET_OBSERVATION_UNAVAILABLE'), { observationStage: 'semantic_read', protocolDiagnostic: error?.protocolDiagnostic });
    }
    if (!current || current.ignored || current.role?.value !== entry.role || nameIdentity(current.name?.value || '') !== entry.nameIdentity
      || entry.document !== this.observedFrames.get(entry.frame.frame.id)) {
      this.references.delete(entry.ref);
      if (transient) throw new BrowserObservationInvalidated(entry.document !== this.observedFrames.get(entry.frame.frame.id) ? 'document_changed' : 'candidate_changed');
      throw new Error('STALE_REFERENCE');
    }
    entry.nodeType = node.nodeType;
    return entry;
  }

  async query(selector, {limit=50,cursor} = {}) {
    const matches = await this.resolve(selector,true);
    const items = matches.map(entry=>{const {ref,role,name,name_truncated}=entry;return {ref,role,name,...this.sourceIdentity(entry),...(name_truncated?{name_truncated:true}:{})};});
    return this.collectionPage(selector, items, matches, {limit,cursor}, 'items', matches.map(({ref,role,nameIdentity})=>[ref,role,nameIdentity]));
  }

  collectionPage(selector, items, entries, {limit=50,cursor}, key, contentIdentity = items) {
    const fingerprint = createHash('sha256').update(JSON.stringify([this.prefix,this.revision,selector,key,contentIdentity])).digest('hex');
    let offset=0;
    if (cursor !== undefined) {
      const parts=String(cursor).split(':');
      if (parts.length!==2 || parts[0]!==fingerprint || !/^[0-9]+$/u.test(parts[1])) throw new Error('STALE_REFERENCE');
      offset=Number(parts[1]);
      if (!Number.isSafeInteger(offset) || offset>items.length) throw new Error('STALE_REFERENCE');
    }
    let end=offset, bytes=0;
    while (end < items.length && end-offset < limit) {
      const size=Buffer.byteLength(JSON.stringify(items[end]));
      if (bytes+size>48000) break;
      bytes+=size;end++;
    }
    if (end === offset && offset < items.length) throw new Error('TARGET_OBSERVATION_UNAVAILABLE');
    for (const entry of entries.slice(offset,end)) {
      this.retainReference(entry);
    }
    return {document_id:this.prefix+':'+this.revision, scope:'loaded_accessibility_tree', total:items.length,
      [key]:items.slice(offset,end), truncated:end<items.length, ...(end<items.length?{next_cursor:fingerprint+':'+end}:{})};
  }

  async table(element, options) {
    if (!['table','grid','treegrid'].includes(element.role)) throw new Error('INVALID_REQUEST');
    const revision=this.revision;
    const {nodes}=await element.frame.session.send('Accessibility.getFullAXTree',{frameId:element.frame.frame.id});
    const source=new Map(nodes.map(node=>[node.nodeId,node]));
    const rows=[], entries=[], identity=[], cellsByRef=new Map();
    const visit=(id,row) => {
      const node=source.get(id);
      if (!node || visited.has(id)) return;
      visited.add(id);
      const role=node.role?.value;
      if (id!==element.axNodeId && ['table','grid','treegrid'].includes(role)) return;
      if (!node.ignored && role==='row' && node.backendDOMNodeId) {
        const entry=this.rememberNode(element.frame,node,false);
        row={ref:entry.ref,cells:[]}; rows.push(row); entries.push(entry);
      }
      if (row && !node.ignored && ['cell','gridcell','columnheader','rowheader'].includes(role)) {
        const full=node.name?.value || '';
        identity.push([node.nodeId,role,full]);
        const text=Array.from(full).slice(0,2000).join('');
        const entry=node.backendDOMNodeId?this.rememberNode(element.frame,node,false):undefined;
        if(entry)cellsByRef.set(entry.ref,entry);
        const cell={...(entry?{ref:entry.ref}:{}),role:role==='gridcell'?'cell':role,text,...(text!==full?{text_truncated:true}:{})};
        // A single pathological row must never exceed the page budget.
        if (row.cells.length<200 && Buffer.byteLength(JSON.stringify(row))+Buffer.byteLength(JSON.stringify(cell))<44000) row.cells.push(cell);
        else row.cells_truncated=true;
        return;
      }
      for (const child of node.childIds || []) visit(child,row);
    };
    const visited=new Set(); visit(element.axNodeId);
    if (revision!==this.revision || !source.has(element.axNodeId)) throw new Error('STALE_REFERENCE');
    const page={...this.collectionPage({ref:element.ref},rows,entries,options,'rows',[rows,identity]),...this.sourceIdentity(element),ref:element.ref};
    for(const row of page.rows)for(const cell of row.cells)if(cellsByRef.has(cell.ref)){
      if(this.references.size>=2000&&!this.references.has(cell.ref))this.references.delete(this.references.keys().next().value);
      this.references.set(cell.ref,cellsByRef.get(cell.ref));
    }
    return {...page,source:'browser_ax',property:'name'};
  }

  async attribute(element, name) {
    const {node} = await element.frame.session.send('DOM.describeNode',{backendNodeId:element.backendNodeId});
    const attributes=node.attributes || [];
    const ownAttributes = new Map();
    for(let i=0;i<attributes.length;i+=2) ownAttributes.set(attributes[i].toLowerCase(),attributes[i+1]);
    // Attribute reads expose only this node's captured attributes. Protect
    // hidden credential inputs too, without inspecting or selecting content.
    if(node.nodeName==='INPUT'&&((ownAttributes.get('type')??'').toLowerCase()==='password'||(ownAttributes.get('autocomplete')??'').toLowerCase().split(/\s+/u).includes('one-time-code')))throw new Error('TAKEOVER_REQUIRED');
    let index=-1; for(let i=0;i<attributes.length;i+=2) if(attributes[i]===name) {index=i;break;}
    let value=index>=0?attributes[index+1]:null;
    let redacted;
    if (value !== null && ['href','src','action','formaction','poster','cite','data','xlink:href'].includes(name.toLowerCase())) {
      try {
        const url=new URL(value,element.frame.frame.url);
        if (url.username || url.password) {
          url.username='';url.password='';value=value.startsWith('//')?url.href.slice(url.protocol.length):url.href;
          redacted=['url_credentials'];
        }
      } catch { /* Preserve exact non-URL source values. */ }
    }
    if (value !== null && Array.from(value).length > 2000) throw Object.assign(new Error('TARGET_CAPABILITY_UNAVAILABLE'), {
      diagnostic: {phase:'read', method:'locator.attribute', expected:'attribute_max_2000'},
    });
    return {attribute:name,value,...(redacted?{redacted}:{})};
  }

  async text(element) {
    const session = element.frame.session;
    const {executionContextId} = await session.send('Page.createIsolatedWorld', {frameId:element.frame.frame.id, worldName:'flower-observation'});
    const {object} = await session.send('DOM.resolveNode', {backendNodeId:element.backendNodeId, executionContextId});
    try {
      const result = await evaluate(session, 'Runtime.callFunctionOn', {objectId:object.objectId, returnByValue:true,
        functionDeclaration:'function(){if(!(this instanceof HTMLElement))return {unsupported:true};const source=this.innerText,metadata={url:this.ownerDocument.URL,title:this.ownerDocument.title};let text="",count=0;for(const character of source){if(count++===12000)return {...metadata,text,truncated:true,scope:"element",source:"browser_dom",property:"innerText"};text+=character;}return {...metadata,text,truncated:false,scope:"element",source:"browser_dom",property:"innerText"};}'}, value => value?.unsupported === true || (typeof value?.text === 'string' && typeof value.truncated === 'boolean' && value.scope === 'element' && value.property === 'innerText'));
      if (result.unsupported) throw Object.assign(new Error('TARGET_CAPABILITY_UNAVAILABLE'), {
        diagnostic: {phase:'read', method:'locator.text', expected:'html_element'},
      });
      return {...result,url:redactedNavigationURL(result.url),...this.sourceIdentity(element),document_id:this.prefix+':'+this.revision,ref:element.ref};
    } finally { if (object.objectId) await session.send('Runtime.releaseObject', {objectId:object.objectId}); }
  }

  async conditionState(selector, { state = 'visible', equals } = {}) {
    let found = false, visible = false, enabled = false, matches = false;
    try {
      const element = await this.resolve(selector, false, true);
      const current = await this.elementState(element);
      found = current.connected;
      visible = current.visible;
      enabled = current.visible && current.enabled;
      if (found && ['text','value'].includes(state)) {
        const {executionContextId}=await element.frame.session.send('Page.createIsolatedWorld',{frameId:element.frame.frame.id,worldName:'flower-observation'});
        const {object}=await element.frame.session.send('DOM.resolveNode',{backendNodeId:element.backendNodeId,executionContextId});
        try {
          matches=await evaluate(element.frame.session, 'Runtime.callFunctionOn',{objectId:object.objectId,returnByValue:true,arguments:[{value:state},{value:equals}],functionDeclaration:'function(state,expected){return (state==="value"?this.value:this.textContent)===expected;}'}, value => typeof value === 'boolean');
        } finally {if(object.objectId)await element.frame.session.send('Runtime.releaseObject',{objectId:object.objectId});}
      }
      // The sampled state belongs to this query only while its unique match
      // retains identity and scope. Reuse resolution, never invent a fallback.
      let currentMatch;
      try { currentMatch = await this.resolve(selector, false, true); }
      catch (error) {
        if (error.message === 'ELEMENT_NOT_FOUND') throw new BrowserObservationInvalidated('candidate_changed');
        throw error;
      }
      if (currentMatch.ref !== element.ref || currentMatch.document !== element.document) throw new BrowserObservationInvalidated(currentMatch.document !== element.document ? 'document_changed' : 'candidate_changed');
    } catch (error) {
      if (error.message !== 'ELEMENT_NOT_FOUND') throw error;
    }
    const met = matches || (state === 'hidden' && !visible) || (state === 'visible' && visible) || (state === 'enabled' && enabled);
    return met ? {state} : {state:'timeout',requested_state:state,last_known:{found,visible,enabled}};
  }

  async elementState(element) {
    const session = element.frame.session;
    const { executionContextId } = await session.send('Page.createIsolatedWorld', { frameId: element.frame.frame.id, worldName: 'flower-observation' });
    const { object } = await session.send('DOM.resolveNode', { backendNodeId: element.backendNodeId, executionContextId });
    try {
      const result = await evaluate(session, 'Runtime.callFunctionOn', { objectId: object.objectId, returnByValue: true,
        functionDeclaration: `function(){
          const node=this.nodeType===9?this.documentElement:this;
          const connected=Boolean(node?.isConnected), node_type=node?.nodeType;
          if(!connected)return {connected:false,node_type,visible:false,enabled:false,readonly:false,editable:false,receives:false};
          let rects, element;
          if(node.nodeType===3){const range=document.createRange();range.selectNodeContents(node);rects=[...range.getClientRects()];element=node.parentElement;}
          else if(node.nodeType===1){rects=[...node.getClientRects()];element=node;}
          else return {unsupported:true,node_type};
          if(!element)return {unsupported:true,node_type};
          const boxes=rects.filter(r=>r.width>0&&r.height>0);
          const r=boxes[0];
          let visible=boxes.length>0,opacity_zero=false,inert=false,aria_disabled=false;
          // Visibility inherits, but descendants may explicitly restore it.
          if(['hidden','collapse'].includes(getComputedStyle(element).visibility))visible=false;
          for(let p=element;p;p=p.parentElement||p.getRootNode()?.host){
            const s=getComputedStyle(p);if(s.display==='none'||s.contentVisibility==='hidden')visible=false;
            opacity_zero ||= Number(s.opacity)===0;inert ||= p.hasAttribute('inert');aria_disabled ||= p.getAttribute('aria-disabled')==='true';
          }
          const enabled=!element.matches(':disabled')&&!inert&&!aria_disabled;
          const readonly=element.readOnly===true;
          const editable=node.nodeType===1&&(element.isContentEditable||element instanceof HTMLTextAreaElement||element instanceof HTMLInputElement)&&!readonly;
          let hit=r?document.elementFromPoint(r.left+r.width/2,r.top+r.height/2):null;
          while(hit?.shadowRoot?.elementFromPoint){const inner=hit.shadowRoot.elementFromPoint(r.left+r.width/2,r.top+r.height/2);if(!inner||inner===hit)break;hit=inner;}
          let receives=false;for(let p=hit;p;p=p.parentElement||p.getRootNode()?.host)if(p===node){receives=true;break;}
          return {connected,node_type,rendered:visible,visible:visible&&!opacity_zero,enabled,readonly,editable,opacity_zero,receives,...(r?{bounds:[r.x,r.y,r.width,r.height]}:{})};
        }` }, value => value?.unsupported === true || typeof value?.connected === 'boolean' && typeof value.visible === 'boolean' && typeof value.enabled === 'boolean' && (!value.visible || (typeof value.readonly === 'boolean' && typeof value.receives === 'boolean' && Array.isArray(value.bounds) && value.bounds.length === 4 && value.bounds.every(Number.isFinite))));
      if (result.unsupported) throw Object.assign(new Error('TARGET_CAPABILITY_UNAVAILABLE'), {diagnostic:{phase:'read',method:'element_state',expected:'element_or_text_layout'}});
      return result;
    } finally { if (object.objectId) await session.send('Runtime.releaseObject', { objectId: object.objectId }); }
  }

  async scrollPosition(element) {
    try {
      if (!element) {
        const { cssVisualViewport: viewport } = await this.transport.send('Page.getLayoutMetrics');
        return { x: viewport.pageX, y: viewport.pageY };
      }
      const session=element.frame.session;
      const {executionContextId}=await session.send('Page.createIsolatedWorld',{frameId:element.frame.frame.id,worldName:'flower-observation'});
      const {object}=await session.send('DOM.resolveNode',{backendNodeId:element.backendNodeId,executionContextId});
      try {
        const result=await evaluate(session, 'Runtime.callFunctionOn',{objectId:object.objectId,returnByValue:true,
          functionDeclaration:'function(){const e=this.nodeType===9?this.scrollingElement:this;if(!e?.isConnected)return null;return {x:e.scrollLeft,y:e.scrollTop};}'}, value => value && [value.x,value.y].every(Number.isFinite));
        return result;
      } finally { if(object.objectId) await session.send('Runtime.releaseObject',{objectId:object.objectId}); }
    } catch { /* Missing offsets are not evidence that an input failed. */ }
    return null;
  }

  actionabilityFailure(state, stage) {
    return Object.assign(new Error('ELEMENT_NOT_ACTIONABLE'), {actionability:{stage,...state}});
  }
  async geometry(element, point) {
    const session=element.frame.session;
    const {quads=[]}=await session.send('DOM.getContentQuads',{backendNodeId:element.backendNodeId});
    const {cssLayoutViewport:viewport}=await session.send('Page.getLayoutMetrics');
    if(!Array.isArray(quads)||quads.some(q=>!Array.isArray(q)||q.length!==8||!q.every(Number.isFinite)))throw new Error('TARGET_OBSERVATION_UNAVAILABLE');
    return {source:'browser_layout',ref:element.ref,...this.sourceIdentity(element),document_id:this.prefix+':'+this.revision,
      coordinate_space:'session_css_pixels',quads,viewport,
      ...(point?{tested_point:point,hit_target:point.x>=0&&point.y>=0&&point.x<viewport.clientWidth&&point.y<viewport.clientHeight&&await this.receivesPoint(element,point.x,point.y)}:{})};
  }

  async actionable(element, action = 'fill', options = {}) {
    const hitTest=action!=='fill';
    const allowed=state=>state.connected&&(hitTest?state.rendered:state.visible)&&(action==='hover'||state.enabled)&&(hitTest||state.editable);
    const before=await this.elementState(element);
    if(!allowed(before))throw this.actionabilityFailure({...before,failed_checks:['connected',hitTest?'rendered':'visible',...(action==='hover'?[]:['enabled']),...(hitTest?[]:['editable'])].filter(key=>!before[key])},'precondition');
    if(!hitTest)return;
    // Pointer actions are direct by default. Scrolling and stability sampling
    // can change page state and therefore require an explicit request.
    const preparation={scroll_into_view:options.scroll_into_view??false,stability_timeout_ms:options.stability_timeout_ms??0};
    const started=performance.now();
    if(preparation.scroll_into_view)await this.effect(()=>element.frame.session.send('DOM.scrollIntoViewIfNeeded',{backendNodeId:element.backendNodeId}),'preparation');
    const deadline=performance.now()+preparation.stability_timeout_ms;
    let previous,previousAt,facts;
    do {
      const state=await this.elementState(element),layout=await this.geometry(element),q=layout.quads[0];
      const point=options.point??(q?{x:(q[0]+q[2]+q[4]+q[6])/4,y:(q[1]+q[3]+q[5]+q[7])/4}:undefined);
      const inside=Boolean(point)&&point.x>=0&&point.y>=0&&point.x<layout.viewport.clientWidth&&point.y<layout.viewport.clientHeight;
      const projected = {};
      const receives=inside&&await this.receivesPoint(element,point.x,point.y,projected);
      const sampledAt=performance.now();
      const stable=preparation.stability_timeout_ms===0||Boolean(previous)&&JSON.stringify(previous)===JSON.stringify(layout.quads);
      const checks={connected:state.connected,rendered:state.rendered,...(action==='hover'?{}:{enabled:state.enabled}),receives,layout_stable:stable};
      facts={...state,...checks,failed_checks:Object.keys(checks).filter(key=>!checks[key]),quads_truncated:layout.quads.length>8||(previous?.length??0)>8,previous_quads:previous?.slice(0,8),current_quads:layout.quads.slice(0,8),...(previousAt===undefined?{}:{sample_interval_ms:Math.round(sampledAt-previousAt)}),tested_point:point,coordinate_space:layout.coordinate_space,viewport:layout.viewport,preparation:{...preparation,elapsed_ms:Math.round(performance.now()-started)}};
      if(allowed(state)&&receives&&stable){await this.validateIdentity(element);return {point,projected,preparation:facts.preparation};}
      previous=layout.quads;previousAt=sampledAt;
      if(performance.now()>=deadline)break;
      await this.delay(Math.min(32,Math.max(0,deadline-performance.now())));
    }while(performance.now()<=deadline);
    throw this.actionabilityFailure(facts,'hit_or_layout');
  }

  async scrollPoint(element) {
    const session = element.frame.session;
    let object;
    try {
      const { executionContextId } = await session.send('Page.createIsolatedWorld', { frameId: element.frame.frame.id, worldName: 'flower-observation' });
      ({ object } = await session.send('DOM.resolveNode', { backendNodeId: element.backendNodeId, executionContextId }));
      // Let the browser own ancestor/frame clipping and transforms. The one-shot
      // observation does not search alternative points or repeat wheel input.
      const result = await evaluate(session, 'Runtime.callFunctionOn', { objectId: object.objectId, returnByValue: true, awaitPromise: true,
        functionDeclaration: `async function(){
          const root=this.nodeType===9, element=root?this.documentElement:this;
          if(!element?.isConnected||!element.getBoundingClientRect)return null;
          const v=visualViewport, width=innerWidth, height=innerHeight;
          let left=v?.offsetLeft||0,top=v?.offsetTop||0,right=left+(v?.width||width),bottom=top+(v?.height||height);
          if(!root){
            const r=await new Promise((resolve,reject)=>{
              const observer=new IntersectionObserver(entries=>{clearTimeout(timer);observer.disconnect();resolve(entries[0].intersectionRect);});
              const timer=setTimeout(()=>{observer.disconnect();reject(new Error('intersection observation unavailable'));},1000);
              observer.observe(element);
            });
            left=Math.max(left,r.left);top=Math.max(top,r.top);right=Math.min(right,r.right);bottom=Math.min(bottom,r.bottom);
          }
          return right>left&&bottom>top?{x:(left+right)/2,y:(top+bottom)/2,width,height}:null;
        }` }, value => value === null || (value && [value.x,value.y,value.width,value.height].every(Number.isFinite) && value.width > 0 && value.height > 0));
      const point=result;
      if (!point) throw new Error('ELEMENT_NOT_ACTIONABLE');
      const {frameTree}=await session.send('Page.getFrameTree');
      if(frameTree.frame.id===element.frame.frame.id)return {x:point.x,y:point.y};
      // Same-process child frames use their session root's input coordinates.
      const {backendNodeId}=await session.send('DOM.getFrameOwner',{frameId:element.frame.frame.id});
      const {quads}=await session.send('DOM.getContentQuads',{backendNodeId});
      const q=quads?.[0];
      if(!q||q.length!==8||!q.every(Number.isFinite))throw new Error('TARGET_OBSERVATION_UNAVAILABLE');
      const u=point.x/point.width,v=point.y/point.height;
      return {x:(1-u)*(1-v)*q[0]+u*(1-v)*q[2]+u*v*q[4]+(1-u)*v*q[6],y:(1-u)*(1-v)*q[1]+u*(1-v)*q[3]+u*v*q[5]+(1-u)*v*q[7]};
    } catch (error) {
      if (error.message === 'ELEMENT_NOT_ACTIONABLE') throw error;
      throw Object.assign(new Error('TARGET_OBSERVATION_UNAVAILABLE'), { observationStage: 'hit_test', protocolDiagnostic: {...(error.protocolDiagnostic || adapterFailure('hit_test','internal_error').protocolDiagnostic),checkpoint:'scroll_intersection'} });
    } finally { if(object?.objectId)await session.send('Runtime.releaseObject',{objectId:object.objectId}); }
  }

  async validateFrameDocument(record) {
    const {frameTree} = await record.session.send('Page.getFrameTree');
    const pending = [frameTree];
    while (pending.length) {
      const current = pending.pop();
      if (current.frame.id === record.frame.id) {
        if (current.frame.loaderId !== record.frame.loaderId || this.observedFrames.get(record.frame.id) !== record) throw new BrowserObservationInvalidated();
        return;
      }
      pending.push(...(current.childFrames || []));
    }
    throw new BrowserObservationInvalidated();
  }

  async receivesPoint(element, x, y, projected) {
    const session = element.frame.session;
    const objects = [];
    let checkpoint = 'point_coordinates';
    try {
      const point = await documentHitPoint(session, x, y);
      checkpoint = 'point_node';
      const hit = await session.send('DOM.getNodeForLocation', { ...point, includeUserAgentShadowDOM: true });
      const { executionContextId } = await session.send('Page.createIsolatedWorld', { frameId: element.frame.frame.id, worldName: 'flower-observation' });
      for (const backendNodeId of [element.backendNodeId, hit.backendNodeId]) {
        const { object } = await session.send('DOM.resolveNode', { backendNodeId, executionContextId });
        objects.push(object.objectId);
      }
      checkpoint = 'target_ancestry';
      let textPoint=false;
      if(element.nodeType===3){
        const {quads}=await session.send('DOM.getContentQuads',{backendNodeId:element.backendNodeId});
        if(!Array.isArray(quads)||quads.some(q=>q.length!==8||!q.every(Number.isFinite)))throw new Error('TARGET_OBSERVATION_UNAVAILABLE');
        textPoint=quads.some(q=>{
          const crosses=[0,2,4,6].map(i=>{const j=(i+2)%8;return (q[j]-q[i])*(y-q[i+1])-(q[j+1]-q[i+1])*(x-q[i]);});
          return crosses.some(n=>n!==0)&&(crosses.every(n=>n>=0)||crosses.every(n=>n<=0));
        });
      }
      const result = await evaluate(session, 'Runtime.callFunctionOn', { objectId: objects[0], arguments: [{ objectId: objects[1] },{value:textPoint}], returnByValue: true,
        // CDP may resolve a generated box as CSSPseudoElement, not a Node.
        // Its originating element owns input; overlays still fail ancestry.
        functionDeclaration: `function(hit,textPoint){
          const target=this.nodeType===9?this.documentElement:this;
          const owner=typeof CSSPseudoElement!=="undefined"&&hit instanceof CSSPseudoElement?hit.element:hit;
          // Text is painted by its containing element. The requested source
          // text quad must contain this exact session-space point; the actual
          // hit must be its owner, with no overlay or alternate target search.
          if(target.nodeType===3)return textPoint&&owner===target.parentElement;
          for(let p=owner;p;p=p.parentElement||(p.getRootNode() instanceof ShadowRoot?p.getRootNode().host:null))if(p===target)return true;
          return false;
        }` }, value => typeof value === 'boolean');
      if (!result) return false;
      // An OOPIF session cannot see an overlay in its embedding document.
      // Validate the same point through each embedding session before input.
      checkpoint = 'embedding_frames';
      let current=session;
      for (;;) {
        const {frameTree}=await current.send('Page.getFrameTree');
        const root=frameTree.frame;
        if (!root.parentId) {
          if (projected && current === this.transport) Object.assign(projected, { x, y });
          return true;
        }
        const parent=this.observedFrames.get(root.parentId);
        if(parent) await this.validateFrameDocument(parent);
        if (!parent || parent.session===current) throw new Error('TARGET_OBSERVATION_UNAVAILABLE');
        const {backendNodeId}=await parent.session.send('DOM.getFrameOwner',{frameId:root.id});
        const {quads}=await parent.session.send('DOM.getContentQuads',{backendNodeId});
        const {cssLayoutViewport:v}=await current.send('Page.getLayoutMetrics');
        const q=quads?.[0];
        if (!q || !v || v.clientWidth<=0 || v.clientHeight<=0) throw new Error('TARGET_OBSERVATION_UNAVAILABLE');
        const u=x/v.clientWidth,w=y/v.clientHeight;
        x=(1-u)*(1-w)*q[0]+u*(1-w)*q[2]+u*w*q[4]+(1-u)*w*q[6];
        y=(1-u)*(1-w)*q[1]+u*(1-w)*q[3]+u*w*q[5]+(1-u)*w*q[7];
        const hit=await parent.session.send('DOM.getNodeForLocation',{...await documentHitPoint(parent.session,x,y),includeUserAgentShadowDOM:true});
        if (hit.backendNodeId!==backendNodeId && hit.frameId!==root.id) return false;
        current=parent.session;
      }
    } catch (error) {
      if (error instanceof BrowserObservationInvalidated) throw error;
      throw Object.assign(new Error('TARGET_OBSERVATION_UNAVAILABLE'), { observationStage: 'hit_test', protocolDiagnostic: {...(error.protocolDiagnostic || adapterFailure('hit_test','internal_error').protocolDiagnostic), checkpoint} });
    }
    finally { for (const objectId of objects) if (objectId) await session.send('Runtime.releaseObject', { objectId }); }
  }

  async effect(operation, stage = 'action') {
    if (((this.stopped || this.operationCancelled) && !this.privateInput) || this.invalid) throw new Error('TAKEOVER_REQUIRED');
    this.uncertainEffect = true;
    this.effectStage = stage;
    let result;
    try { result = await operation(); }
    catch (error) {
      if (['TARGET_PERMISSION_REQUIRED', 'TARGET_CAPABILITY_UNAVAILABLE'].includes(error.message) || error.focusRejected === true) this.uncertainEffect = false;
      throw error;
    }
    this.uncertainEffect = false;
    this.effectCount++;
    if (stage === 'preparation' || stage === 'focus') this.preparationCount++;
    return result;
  }

  async focus(element) {
    const rejected = () => Object.assign(new Error('ELEMENT_NOT_ACTIONABLE'), { focusRejected: true });
    // RootWebArea is AX-focusable but its backing Document is not an element.
    // Page-level keys use ui.key; never silently change a locator's target.
    const { node } = await element.frame.session.send('DOM.describeNode', { backendNodeId: element.backendNodeId });
    if (node.nodeType !== 1) throw rejected();
    await this.effect(async () => {
      try { await element.frame.session.send('DOM.focus', { backendNodeId: element.backendNodeId }); }
      catch (error) {
        // These exact rejections precede input. Detachment and missing replies
        // cannot prove that focus did not happen and must remain uncertain.
        if (error.message === 'ELEMENT_NOT_ACTIONABLE' || [
          'cdpSession.send: Protocol error (DOM.focus): Node is not an Element',
          'cdpSession.send: Protocol error (DOM.focus): Element is not focusable',
        ].includes(error.message)) throw rejected();
        throw error;
      }
    }, 'focus');
  }

  hidePointer() {
    const pointer = this.pointer;
    this.pointer = undefined;
    if (pointer) {
      try { pointer.observe({kind:'hide', viewport_key:pointer.preview.key}); } catch { /* Observer disconnected. */ }
    }
  }

  // Check geometry alongside input. A late observation drops feedback.
  previewInput(session, parameters, projected) {
    const pointer = this.pointer;
    if (!pointer || this.privateInput) return;
    const {view, key, revision} = pointer.preview;
    const point = session === this.transport ? parameters : projected;
    const x = (point?.x - view.offset_x) / view.capture_width;
    const y = (point?.y - view.offset_y) / view.capture_height;
    if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return this.hidePointer();
    const {type, button, buttons, clickCount, deltaX, deltaY} = parameters;
    const kind = {mouseMoved: buttons ? 'drag' : 'move', mousePressed:'press', mouseReleased:'release', mouseWheel:'scroll'}[type];
    if (!kind) return;
    // A single command may span a scroll or resize. Recheck each button
    // edge and bound geometry reads during rapid motion. Never await a sample
    // in the input path, even when the top frame is slow to respond.
    const now = performance.now();
    if (!pointer.metrics || kind === 'press' || kind === 'release' || now - pointer.sampledAt >= 50) {
      pointer.metrics = this.transport.send('Page.getLayoutMetrics').catch(() => undefined);
      pointer.sampledAt = now;
    }
    const sample = pointer.metrics;
    return () => {
      pointer.feedback = Promise.all([pointer.feedback, sample]).then(([, metrics]) => {
        if (this.pointer !== pointer) return;
        if (this.stopped || this.operationCancelled || this.revision !== revision || !matchesViewport(view, metrics)) return this.hidePointer();
        pointer.observe({kind, x, y, viewport_key:key, button, count:clickCount,
          dx:Math.sign(deltaX || 0), dy:Math.sign(deltaY || 0)});
      }).catch(() => {});
    };
  }

  async input(session, method, parameters, releasing = false, projected) {
    if (!releasing && (this.stopped || this.operationCancelled) && !this.privateInput) throw new Error('TAKEOVER_REQUIRED');
    const heldKey = method === 'Input.dispatchKeyEvent' ? `key:${parameters.key}` : `mouse:${parameters.button}`;
    const down = ['keyDown', 'rawKeyDown', 'mousePressed'].includes(parameters.type);
    const up = ['keyUp', 'mouseReleased'].includes(parameters.type);
    if (down) this.heldInput.set(heldKey, { session, method, parameters });
    if (releasing) await session.send(method, parameters);
    else {
      let acknowledged;
      if (method === 'Input.dispatchMouseEvent' && this.pointer) {
        try { acknowledged = this.previewInput(session, parameters, projected); } catch { this.hidePointer(); }
      }
      await this.effect(() => { this.inputPosted++; return session.send(method, parameters); }, 'input_delivery');
      this.inputAcknowledged++;
      acknowledged?.();
    }
    if (method === 'Input.dispatchMouseEvent' && parameters.type === 'mouseMoved') {
      for (const held of this.heldInput.values()) if (held.session === session && held.method === method) {
        held.parameters = { ...held.parameters, x: parameters.x, y: parameters.y };
      }
    }
    if (up) this.heldInput.delete(heldKey);
  }

  async releaseInput() {
    const failures = [];
    for (const [key, held] of this.heldInput) {
      const parameters = { ...held.parameters, type: held.method === 'Input.dispatchKeyEvent' ? 'keyUp' : 'mouseReleased' };
      delete parameters.text; delete parameters.commands; parameters.modifiers=0; parameters.buttons=0; delete parameters.autoRepeat;
      try { await this.input(held.session, held.method, parameters, true); }
      catch (error) { failures.push(error); }
      finally { this.heldInput.delete(key); }
    }
    if (failures.length) throw new AggregateError(failures, 'Browser input release failed');
  }

  async editText(element, text, replace) {
    if ((this.stopped || this.operationCancelled) && !this.privateInput) throw new Error('TAKEOVER_REQUIRED');
    let frame = element?.frame;
    if (!frame) {
      const frames = await this.frames();
      // hasFocus() includes ancestor documents. The deepest focused document
      // owns typing, including private sign-in fields inside an iframe.
      for (const candidate of [...frames].reverse()) {
        if (await this.inFrame(candidate, "document.hasFocus() && !['IFRAME','FRAME'].includes(document.activeElement?.tagName)", value => typeof value === 'boolean')) { frame = candidate; break; }
      }
      if (!frame) throw new Error('ELEMENT_NOT_FOUND');
    }
    const { executionContextId } = await protocolRead(frame.session, 'Page.createIsolatedWorld', { frameId: frame.frame.id, worldName: 'flower-observation' }, value => Number.isInteger(value?.executionContextId));
    const node = element ? (await frame.session.send('DOM.resolveNode', { backendNodeId: element.backendNodeId, executionContextId })).object : undefined;
    try {
      if ((this.stopped || this.operationCancelled) && !this.privateInput) throw new Error('TAKEOVER_REQUIRED');
      const result = await this.effect(() => evaluate(frame.session, 'Runtime.callFunctionOn', { executionContextId: node ? undefined : executionContextId, ...(node ? { objectId: node.objectId } : {}),
        functionDeclaration: `function(text,replace){const element=replace?this:document.activeElement;if(!element)return false;element.focus();if(replace){if(typeof element.select==='function')element.select();else{const range=document.createRange();range.selectNodeContents(element);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);}}return document.execCommand(text===''&&replace?'delete':'insertText',false,text);}`,
        arguments: [{ value: text }, { value: replace }], returnByValue: true }, value => typeof value === 'boolean'));
      if (!result) throw new Error('TARGET_CAPABILITY_UNAVAILABLE');
    } finally { if (node?.objectId) await frame.session.send('Runtime.releaseObject', { objectId: node.objectId }); }
  }

  async navigate(command, parameters, {wait_until = 'load', timeout_ms = 20000} = {}) {
    const started = performance.now();
    const rank = {response:0,commit:1,domcontentloaded:2,load:3};
    let ready, loaderId, frameId, sameDocument = false, acknowledged = false;
    const reached = new Promise(resolve => { ready = resolve; });
    const stages = new Map();
    const roots = [];
    const withinFrames = new Set();
    let previousLoader;
    if (command !== 'Page.navigate') {
      const {frameTree} = await this.transport.send('Page.getFrameTree');
      frameId = frameTree.frame.id;
      previousLoader = frameTree.frame.loaderId;
    }
    const currentStage = () => stages.get(loaderId) || 'response';
    const check = () => { sameDocument = !loaderId && Boolean(frameId) && withinFrames.has(frameId); if (acknowledged && (sameDocument || rank[currentStage()] >= rank[wait_until])) ready(); };
    const committed = event => {
      if (event.frame.parentId) return;
      roots.push(event.frame);
      stages.set(event.frame.loaderId, stages.get(event.frame.loaderId) || 'commit');
      if (acknowledged && !loaderId && (!frameId || event.frame.id === frameId) && event.frame.loaderId !== previousLoader) loaderId = event.frame.loaderId;
      check();
    };
    const lifecycle = event => {
      if (!['DOMContentLoaded','load'].includes(event.name)) return;
      const stage = event.name === 'load' ? 'load' : 'domcontentloaded';
      if (rank[stage] > rank[stages.get(event.loaderId) || 'response']) stages.set(event.loaderId,stage);
      check();
    };
    const within = event => { withinFrames.add(event.frameId); check(); };
    this.transport.on('Page.frameNavigated', committed);
    this.transport.on('Page.navigatedWithinDocument', within);
    this.transport.on('Page.lifecycleEvent', lifecycle);
    let interrupted, timer;
    const cancelled = new Promise(resolve => { interrupted = () => { if (this.stopped || this.operationCancelled || this.invalid) resolve(); }; this.listeners.add(interrupted); });
    const receipt = state => ({command_acknowledged:true,navigation_stage:sameDocument?'same_document':currentStage(),
      wait:{state,wait_until,timeout_ms,elapsed_ms:Math.round(performance.now()-started)}});
    try {
      const result = await this.effect(() => this.transport.send(command, parameters));
      if (!result || typeof result !== 'object' || Array.isArray(result)
        || (result.errorText !== undefined && typeof result.errorText !== 'string')
        || (result.isDownload !== undefined && typeof result.isDownload !== 'boolean')
        || ['loaderId','frameId'].some(key => result[key] !== undefined && (typeof result[key] !== 'string' || !result[key]))) throw new Error('INVALID_NAVIGATION_RESPONSE');
      loaderId = result.loaderId;
      frameId = result.frameId || frameId;
      if (!loaderId) loaderId = roots.find(frame => (!frameId || frame.id === frameId) && frame.loaderId !== previousLoader)?.loaderId;
      acknowledged = true;
      if (result.isDownload) return {download_started:true,command_acknowledged:true,navigation_stage:'download'};
      this.invalidate();
      if (result.errorText) {
        if (/ERR_UNKNOWN_URL_SCHEME|ERR_DISALLOWED_URL_SCHEME|ERR_BLOCKED_BY_ADMINISTRATOR/u.test(result.errorText)) throw new Error('TARGET_CAPABILITY_UNAVAILABLE');
        if (/ERR_ACCESS_DENIED/u.test(result.errorText)) throw new Error('TARGET_PERMISSION_REQUIRED');
        throw new BrowserNavigationError('response', result.errorText);
      }
      check();
      const state = await Promise.race([reached.then(()=>'reached'), cancelled.then(()=>'cancelled'),
        new Promise(resolve => { timer = setTimeout(()=>resolve('timeout'),Math.max(0,timeout_ms-(performance.now()-started))); })]);
      if (this.stopped || this.operationCancelled || this.invalid) throw new Error('TAKEOVER_REQUIRED');
      return receipt(state);
    } finally {
      clearTimeout(timer);
      this.transport.off('Page.frameNavigated', committed);
      this.transport.off('Page.navigatedWithinDocument', within);
      this.transport.off('Page.lifecycleEvent', lifecycle);
      this.listeners.delete(interrupted);
    }
  }

  recordDownload(record) {
    const previous = this.downloads.get(record.id);
    if (!previous && this.downloads.size >= 32) this.downloads.delete(this.downloads.keys().next().value);
    this.downloads.set(record.id, { ...previous, ...record, sequence: previous?.sequence ?? ++this.downloadSequence });
    this.changed();
  }

  downloadCursor() {
    const cursor = crypto.randomUUID();
    if (this.downloadCursors.size >= 32) this.downloadCursors.delete(this.downloadCursors.keys().next().value);
    this.downloadCursors.set(cursor, this.downloadSequence);
    return { cursor, downloads: [...this.downloads.values()] };
  }

  async waitForDownload({ id, after, timeout_ms = 10000 } = {}) {
    if ((id === undefined) === (after === undefined) || (id !== undefined && (typeof id !== 'string' || !id || id.length > 128))
      || (after !== undefined && (typeof after !== 'string' || !this.downloadCursors.has(after)))
      || !Number.isInteger(timeout_ms) || timeout_ms < 0 || timeout_ms > 30000) throw new Error('INVALID_REQUEST');
    const sequence = after === undefined ? undefined : this.downloadCursors.get(after);
    const deadline = Date.now() + timeout_ms;
    for (;;) {
      let changed, timer;
      const notification = new Promise(resolve => { changed = resolve; this.listeners.add(changed); });
      try {
        if (this.stopped || this.operationCancelled || this.invalid) throw new Error('TAKEOVER_REQUIRED');
        const candidates = id ? [this.downloads.get(id)].filter(Boolean) : [...this.downloads.values()].filter(download => download.sequence > sequence);
        if (candidates.length > 1) throw Object.assign(new Error('AMBIGUOUS_DOWNLOAD'), { downloads: candidates.map(download => ({ ...download })) });
        const download = candidates[0];
        if (download && download.state !== 'in_progress') return { download: { ...download } };
        if (Date.now() >= deadline) return { state: 'timeout', ...(download ? { download: { ...download } } : {}) };
        await Promise.race([notification, new Promise(resolve => { timer = setTimeout(resolve, deadline - Date.now()); })]);
      } finally { clearTimeout(timer); this.listeners.delete(changed); }
    }
  }

  async delay(milliseconds, revision) {
    let changed, timer;
    try {
      await Promise.race([
        new Promise(resolve => { timer = setTimeout(resolve, milliseconds); }),
        new Promise(resolve => { changed = () => { if (this.stopped || this.operationCancelled || this.invalid || (revision !== undefined && revision !== this.revision)) resolve(); }; this.listeners.add(changed); changed(); }),
      ]);
      if (this.stopped || this.operationCancelled || this.invalid) throw new Error('TAKEOVER_REQUIRED');
      if (revision !== undefined && revision !== this.revision) throw new Error('STALE_REFERENCE');
    } finally { clearTimeout(timer); this.listeners.delete(changed); }
  }

  async setControlValue(element,value){
    return withDOM(this,element,function(value,dryRun=false){
      if(this.disabled||this.readOnly)return {unsupported:true};
      if(this instanceof HTMLSelectElement){
        const values=Array.isArray(value)?value:[value];
        if(!values.every(v=>typeof v==='string')||(!this.multiple&&values.length!==1)||values.some(v=>![...this.options].some(o=>o.value===v)))return {invalid:true};
        if(dryRun)return {validated:true};
        for(const option of this.options)option.selected=values.includes(option.value);
      }else if(this instanceof HTMLInputElement&&['checkbox','radio'].includes(this.type)){
        if(typeof value!=='boolean')return {invalid:true};if(dryRun)return {validated:true};this.checked=value;
      }else if(this instanceof HTMLInputElement&&['range','number'].includes(this.type)){
        if(typeof value!=='number'||!Number.isFinite(value))return {invalid:true};if(dryRun)return {validated:true};this.value=String(value);
      }else return {unsupported:true};
      this.dispatchEvent(new Event('input',{bubbles:true}));this.dispatchEvent(new Event('change',{bubbles:true}));
      return {action_executed:true,mechanism:'dom_property_and_synthetic_events',value:this instanceof HTMLSelectElement?[...this.selectedOptions].map(o=>o.value):['checkbox','radio'].includes(this.type)?this.checked:this.value};
    },[value],true);
  }

  async inputSequence(args){
    const timingOnly=args.events.every(event=>event.type==='wait');
    const revision=timingOnly?undefined:this.revision;
    if(!timingOnly)await this.preparePage();
    const held=new Set(), bits={Alt:1,Control:2,Meta:4,Shift:8};
    for(const event of args.events){
      if(revision!==undefined&&revision!==this.revision)throw new Error('STALE_REFERENCE');
      if(event.type==='wait'){await this.delay(event.duration_ms,revision);continue;}
      if(event.type==='keyDown'||event.type==='keyUp'){
        let key=validateBrowserAction({action:'key',key:event.key},this.privateInput).key;
        if(bits[key.key]){if(event.type==='keyDown')held.add(key.key);else held.delete(key.key);}
        const names=[...new Set([...held,...event.modifiers??[]])];
        key=validateBrowserAction({action:'key',key:[...names,event.key].join('+')},this.privateInput).key;
        if(event.type==='keyUp')delete key.text;
        await this.input(this.transport,'Input.dispatchKeyEvent',{...key,type:event.type,autoRepeat:event.repeat??false});
      }else{
        await this.input(this.transport,'Input.dispatchMouseEvent',{type:event.type,x:event.x,y:event.y,button:event.button??'left',buttons:event.buttons??0,clickCount:event.click_count??1,modifiers:[...new Set([...held,...event.modifiers??[]])].reduce((mask,name)=>mask|bits[name],0)});
      }
    }
    return {action_executed:true,mechanism:'browser_input',completed_events:args.events.length,execution_mode:'background'};
  }

  async action(args) {
    if (this.invalid) throw new Error('TARGET_CONNECTION_REQUIRED');
    const validated = validateBrowserAction(args, this.privateInput);
    if (args.action === 'capabilities') return {source:'browser',reads:['ax','dom','selection','query','table','text','attribute','geometry'],actions:['hover','click','select_text','select_range','select_all','replace_selection','copy','cut','paste','fill','key','drag','scroll','set_value','set_files','input_sequence','clipboard'],background:true,conditions:{clipboard:'full_access_and_browser_permission',set_value:'supported_html_controls',perform_action:'unsupported',clipboard_scope:'system',source:'authorized_frames_only'}};
    if(args.action==='clipboard')return browserClipboard(this,args);
    if(args.action==='input_sequence')return this.inputSequence(args);
    if (args.action === 'query') return this.query(args.selector,args);
    const element = args.selector ? await this.resolve(args.selector,false,false,args.action==='source') : undefined;
    if(args.action==='source')return browserSource(this,element,args);
    if(args.action==='geometry')return this.geometry(element,args.point);
    if(['selection','select_text','select_range','select_all','replace_selection'].includes(args.action))return browserSelection(this,element,args);
    if(args.action==='paste')return browserPaste(this,element,args);
    if(['copy','cut'].includes(args.action))return browserEditCommand(this,element,args);
    if(args.action==='set_files')return withDOM(this,element,function(files,dryRun=false){
      if(!(this instanceof HTMLInputElement)||this.type!=='file'||this.disabled)return {unsupported:true};
      if(!this.multiple&&files.length!==1)return {invalid:true};
      if(dryRun)return {validated:true};
      const transfer=new DataTransfer();
      for(const file of files)transfer.items.add(new File([Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0))],file.name,{type:file.mime_type}));
      this.files=transfer.files;this.dispatchEvent(new Event('input',{bubbles:true}));this.dispatchEvent(new Event('change',{bubbles:true}));
      return {action_executed:true,mechanism:'dom_file_selection_and_synthetic_events',files:[...this.files].map(f=>({name:f.name,mime_type:f.type,size_bytes:f.size})),scope:'supplied_bytes_only'};
    },[args.files],true);
    if(args.action==='set_value')return this.setControlValue(element,args.value);
    if(args.action==='perform_action')throw new Error('TARGET_CAPABILITY_UNAVAILABLE');
    if (args.action === 'table') return this.table(element,args);
    if (args.action === 'attribute') return {...await this.attribute(element,args.attribute),...this.sourceIdentity(element),document_id:this.prefix+':'+this.revision,ref:element.ref};
    if (args.action === 'text') return this.text(element);
    if (args.action === 'read') {
      const observed = await this.observe({ root_ref: element.ref, limit: 1 });
      return { semantic_schema_version: 2, node: observed.nodes[0],...this.sourceIdentity(element),document_id:observed.document_id,ref:element.ref };
    }
    if (['click', 'fill'].includes(args.action) && !element) throw new Error('INVALID_REQUEST');
    if (args.action === 'fill' && !['textbox', 'searchbox', 'combobox'].includes(element.role)) throw new Error('INVALID_REQUEST');
    await this.preparePage();
    if (args.action === 'fill') {
      if (typeof args.text !== 'string' || args.text.length > 20000 || !['textbox', 'searchbox', 'combobox'].includes(element.role)) throw new Error('INVALID_REQUEST');
      await this.actionable(element);
      await this.editText(element, args.text, true);
    } else if (args.action === 'click' || args.action === 'pointer_click' || args.action === 'double_click' || args.action === 'hover') {
      let x = args.x, y = args.y;
      let target = this.transport,pointerPreparation,projected;
      if (element) {
        target = element.frame.session;
        const prepared=await this.actionable(element,args.action,args);
        ({x,y}=prepared.point);
        pointerPreparation=prepared.preparation;
        projected=prepared.projected;
      }
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) throw new Error('INVALID_REQUEST');
      const button=args.button??'left',modifiers=(args.modifiers??[]).reduce((mask,key)=>mask|({Alt:1,Control:2,Meta:4,Shift:8}[key]),0);
      await this.input(target,'Input.dispatchMouseEvent',{type:'mouseMoved',x,y,modifiers},false,projected);
      if(args.action==='hover')return {action_executed:true,input_dispatched:true,mechanism:'browser_input',execution_mode:'background',point:{x,y},preparation:pointerPreparation};
      for (let clickCount = 1; clickCount <= (args.click_count??(args.action === 'double_click' ? 2 : 1)); clickCount++) {
        await this.input(target, 'Input.dispatchMouseEvent', { type: 'mousePressed', button, modifiers, clickCount, x, y }, false, projected);
        if(args.duration_ms)await this.delay(args.duration_ms,this.revision);
        await this.input(target, 'Input.dispatchMouseEvent', { type: 'mouseReleased', button, modifiers, clickCount, x, y }, false, projected);
      }
      return {action_executed:true,input_dispatched:true,mechanism:'browser_input',execution_mode:'background',point:{x,y},preparation:pointerPreparation};
    } else if (args.action === 'type') {
      if (typeof args.text !== 'string' || args.text.length > 20000) throw new Error('INVALID_REQUEST');
      await this.editText(undefined, args.text, false);
    } else if (args.action === 'key') {
      if (element) await this.focus(element);
      const parameters = validated.key;
      const target = element?.frame.session || this.transport;
      await this.input(target, 'Input.dispatchKeyEvent', { type: 'keyDown', ...parameters });
      const release = { ...parameters }; delete release.text;
      await this.input(target, 'Input.dispatchKeyEvent', { type: 'keyUp', ...release });
    } else if (args.action === 'scroll') {
      if (!Number.isFinite(args.delta_y) || !Number.isFinite(args.delta_x ?? 0)) throw new Error('INVALID_REQUEST');
      const target = element?.frame.session || this.transport;
      if (element && element.nodeType !== 9) {
        await this.effect(() => target.send('DOM.scrollIntoViewIfNeeded', { backendNodeId: element.backendNodeId }), 'preparation');
      }
      if ((args.x !== undefined || args.y !== undefined) && (!Number.isFinite(args.x) || !Number.isFinite(args.y) || args.x < 0 || args.y < 0)) throw new Error('INVALID_REQUEST');
      const point = element ? await this.scrollPoint(element) : {x:args.x ?? 1,y:args.y ?? 1};
      const {x,y}=point;
      const projected = {};
      if(element && !await this.receivesPoint(element,x,y,projected)) throw new Error('ELEMENT_NOT_ACTIONABLE');
      const revision=this.revision, document=element?.document;
      const before=await this.scrollPosition(element);
      await this.input(target, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaY: args.delta_y, deltaX: args.delta_x || 0 }, false, projected);
      let after=await this.scrollPosition(element);
      if(revision!==this.revision || element && document!==this.observedFrames.get(element.frame.frame.id)) after=null;
      return {action_executed:true,input_dispatched:true,preparation_executed:Boolean(element&&element.nodeType!==9),execution_mode:'background',scroll_progress:{
        scope:element?'requested_element':'viewport',...(element?{measured_ref:element.ref,frame_id:element.frame.frame.id}:{}),
        document_id:this.prefix+':'+revision,before,after,
        offset_changed:before&&after ? before.x!==after.x||before.y!==after.y : null,
        scroll_effect:'unknown',measurement:'immediate_after_dispatch'}};
    } else if (args.action === 'drag') {
      for (const key of ['from_x', 'from_y', 'to_x', 'to_y']) if (!Number.isFinite(args[key]) || args[key] < 0) throw new Error('INVALID_REQUEST');
      const revision = this.revision, duration = args.duration_ms ?? 0;
      await this.input(this.transport, 'Input.dispatchMouseEvent', { modifiers:(args.modifiers??[]).reduce((m,k)=>m|({Alt:1,Control:2,Meta:4,Shift:8}[k]),0), type: 'mousePressed', button: args.button??'left', clickCount: 1, x: args.from_x, y: args.from_y });
      // Schedule against one monotonic start; transport latency must not add
      // another full delay to every step. Cancellation wakes the same wait.
      const started = performance.now(), steps = Math.max(1, Math.min(120, Math.ceil(duration / 16)));
      for (let step = 1; step <= steps; step++) {
        if (duration > 0) await this.delay(Math.max(0, started + duration * step / steps - performance.now()), revision);
        if (revision !== this.revision) throw new Error('STALE_REFERENCE');
        await this.input(this.transport, 'Input.dispatchMouseEvent', { modifiers:(args.modifiers??[]).reduce((m,k)=>m|({Alt:1,Control:2,Meta:4,Shift:8}[k]),0), type: 'mouseMoved', button: args.button??'left', buttons: ({left:1,right:2,middle:4}[args.button??'left']),
          x: args.from_x + (args.to_x - args.from_x) * step / steps, y: args.from_y + (args.to_y - args.from_y) * step / steps });
      }
      if (revision !== this.revision) throw new Error('STALE_REFERENCE');
      await this.input(this.transport, 'Input.dispatchMouseEvent', { modifiers:(args.modifiers??[]).reduce((m,k)=>m|({Alt:1,Control:2,Meta:4,Shift:8}[k]),0), type: 'mouseReleased', button: args.button??'left', clickCount: 1, x: args.to_x, y: args.to_y });
    } else throw new Error('INVALID_REQUEST');
    return { action_executed: true, execution_mode: 'background' };
  }
}
