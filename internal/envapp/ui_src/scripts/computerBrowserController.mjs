import { BrowserComputerPage, BrowserNavigationError, BrowserObservationInvalidated, navigationURL, redactedNavigationURL } from './computerBrowserPage.mjs';
import { adapterFailure } from './computerBrowserEvaluation.mjs';
import { argumentFailure, validateBrowserAction, validateNavigationOptions } from './computerBrowserArguments.mjs';
import { matchesViewport, viewportGeometry, sameGeometry, screenshotGeometry, imageCoordinates } from './computerBrowserFrame.mjs';

// Internal invocation metadata, removed before any result crosses the adapter.
const observationRevision = Symbol('observationRevision');
const inputReceipt = Symbol('inputReceipt');
const inputReleased = Symbol('inputReleased');
// These operations return delivery facts, not page content or application state.
const receiptActions = new Set(['click','pointer_click','double_click','hover','fill','type','key','scroll','drag','input_sequence']);

const rejections = new Set(['INVALID_REQUEST', 'ELEMENT_NOT_ACTIONABLE', 'AMBIGUOUS_DOWNLOAD', 'STALE_REFERENCE', 'AMBIGUOUS_ELEMENT', 'ELEMENT_NOT_FOUND', 'CONDITION_TIMEOUT', 'TARGET_CAPABILITY_UNAVAILABLE', 'TARGET_PERMISSION_REQUIRED', 'TARGET_CONNECTION_REQUIRED', 'TARGET_NOT_READY', 'TARGET_NOT_ALLOWED', 'TAKEOVER_REQUIRED']);

// One tool/safety/result path for the managed helper and the extension. The
// Runtime passes each invocation's current grants; the page never owns them.
export class BrowserComputerController {
  constructor(transport, pageOptions) {
    this.transport = transport;
    this.page = new BrowserComputerPage(transport, pageOptions);
  }
  async initialize() { await this.page.initialize(); }
  close() { this.page.close(); }
  cancel(internal = false) { this.page.cancel(internal); }
  async capture(targetID) {
    const before = targetID ? await viewportGeometry(this.transport) : undefined;
    // Let Chromium capture its complete rendered viewport. A CSS-sized clip is
    // not a screenshot-pixel rectangle under browser zoom or device scaling.
    const { data } = await this.transport.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    if (!before) return { mime: 'image/png', data };
    const after = await viewportGeometry(this.transport);
    if (!sameGeometry(before,after)) throw Object.assign(new Error('TARGET_OBSERVATION_UNAVAILABLE'), { observationStage: 'capture', observationReason: 'viewport_unstable' });
    return { mime: 'image/png', data, geometry: screenshotGeometry(data,after,`${this.page.prefix}:${this.page.revision}`,targetID) };
  }
  pause(safety, executed) {
    return { result: { code: 'TAKEOVER_REQUIRED', action_executed: executed }, safety };
  }
  async targetChange(executed) {
    const opener = this.transport.tabId === undefined
      ? (await this.transport.send('Target.getTargetInfo')).targetInfo.targetId : String(this.transport.tabId);
    return { result: { target_changed: true, opener_tab_id: opener,
      opened_pages: this.page.openedPages, action_executed: executed, execution_mode: 'background' },
      safety: { level: 'routine', reason_codes: [], safe_to_capture: false, safe_to_send_to_model: false } };
  }
  async readObservation(read, stage = 'semantic_read', identity = this.page.observationIdentity()) {
    // A read samples once. Callers that need temporal sampling can use the
    // explicit wait/condition primitives; this layer must not choose a wait.
    const scope = ['safety_scan','frame_inventory'].includes(stage) ? 'safety' : 'content';
    try {
      const result = await read();
      // Confirmed privacy evidence wins over concurrent inventory changes.
      if (stage === 'safety_scan' && result.level === 'takeover') return result;
      if (!this.page.identityCurrent(identity)) throw this.page.identityFailure(identity);
      return result;
    } catch (error) {
      if (this.page.invalid || this.page.guardFailure) throw new Error('TARGET_CONNECTION_REQUIRED');
      if (error instanceof BrowserObservationInvalidated) {
        error.observationStage ||= stage;
        error.invalidation = {...error.invalidation,scope};
        throw error;
      }
      if (rejections.has(error.message)) throw error;
      const reason = ['reference_not_retained','viewport_unstable'].includes(error.observationReason) ? error.observationReason : undefined;
      throw Object.assign(new Error('TARGET_OBSERVATION_UNAVAILABLE'), {observationStage:stage,
        ...(reason ? {observationReason:reason} : {protocolDiagnostic:error.protocolDiagnostic || adapterFailure(stage,'internal_error').protocolDiagnostic})});
    }
  }

  // This transient mapping cannot authorize input or replace the model anchor.
  async capturePreview() {
    const page = this.page, revision = page.revision;
    const view = await viewportGeometry(this.transport).catch(() => undefined);
    const frame = await this.capture();
    const after = view && await this.transport.send('Page.getLayoutMetrics').catch(() => undefined);
    if (revision === page.revision && view && matchesViewport(view, after)) {
      if (page.preview?.revision !== revision || !sameGeometry(page.preview.view, view)) {
        page.preview = { revision, view, key: crypto.randomUUID() };
      }
      frame.viewport_key = page.preview.key;
    } else page.preview = undefined;
    return frame;
  }

  async execute(request, observe) {
    const page = this.page;
    if (observe && !request.user_control && !request.recovery_observation && !request.live_frame && page.preview) {
      page.pointer = { observe, preview: page.preview };
    }
    try {
      const response = await this.runCommand(request);
      if (response.error || response.safety?.level === 'takeover' || response.result?.target_changed) page.hidePointer();
      return response;
    } finally { page.pointer = undefined; }
  }

  async runCommand(request) {
    const beforeEffects = this.page.effectCount;
    this.actionCompleted = false;
    this.effectStart = {preparations:this.page.preparationCount, posted:this.page.inputPosted, acknowledged:this.page.inputAcknowledged};
    let response = await this.executeOperation(request);
    try { if(!response[inputReleased])await this.page.releaseInput(); delete response[inputReleased]; }
    catch {
      this.frameAnchor = undefined;
      this.page.close();
      await this.page.releasePage();
      return this.unknownEffect('input_release');
    }
    if (this.page.uncertainEffect || response.error === 'EFFECT_OUTCOME_UNKNOWN') {
      this.frameAnchor = undefined;
      this.page.close();
      await this.page.releasePage();
      return this.unknownEffect();
    }
    if (request.script_operation === true && ['browser_navigate', 'browser_go_back', 'browser_reload'].includes(request.tool_name)
      && !response.error && response.result?.observation_invalidated) {
      // Receipt-only publication still respects control changes during cleanup.
      // It carries no current-page content and needs no additional page scan.
      if (this.page.invalid || this.page.guardFailure || this.page.requiredURL || this.page.requiredOrigin || this.page.stopped || this.page.operationCancelled)
        response = await this.operationFailure(new Error('TARGET_CONNECTION_REQUIRED'), request, beforeEffects);
      else if (this.page.openedPages.length) response = await this.targetChange(this.actionCompleted);
    }
    if (response[inputReceipt]) {
      delete response[inputReceipt];
      try {
        // Keep real privacy/control boundaries. A failed optional read cannot
        // revoke acknowledged input or export unchecked page content.
        const safety = await this.readObservation(() => this.page.safety(), 'safety_scan');
        if (safety.level === 'takeover') response = this.pause(safety, this.actionCompleted);
      } catch (error) {
        if (error.message !== 'TARGET_OBSERVATION_UNAVAILABLE' && !(error instanceof BrowserObservationInvalidated))
          response = await this.operationFailure(error, request, beforeEffects);
        else response.result.post_action_check = {state:'unavailable', ...(error.protocolDiagnostic ? {diagnostic:error.protocolDiagnostic} : {})};
      }
      if (this.page.invalid || this.page.guardFailure || this.page.requiredURL || this.page.requiredOrigin || this.page.stopped || this.page.operationCancelled)
        response = await this.operationFailure(new Error('TARGET_CONNECTION_REQUIRED'), request, beforeEffects);
      else if (this.page.openedPages.length) response = await this.targetChange(this.actionCompleted);
    }
    if (response[observationRevision] !== undefined) {
      try { response = await this.publishObservation(response); }
      catch(error) { response = await this.operationFailure(error, request, beforeEffects); }
    }

    // A viewer-only sample never replaces the model anchor. Input retires the
    // old anchor unless this operation returned a newly captured model frame.
    if ((this.page.effectCount > beforeEffects && !response.result?.frame_geometry)
      || response.error || response.safety?.level === 'takeover'
      || response.result?.target_changed || response.result?.observation_invalidated) {
      this.frameAnchor = undefined;
    } else if (response.result?.frame_geometry) this.frameAnchor = response.result.frame_geometry;
    if (response.result && this.effectStart) Object.assign(response.result, this.effectProgress());
    return response;
  }
  async publishObservation(response) {
    const identity=response[observationRevision];
    delete response[observationRevision];
    const safety=await this.readObservation(()=>this.page.safety(),'safety_scan');
    if(safety.level==='takeover')return this.pause(safety,this.actionCompleted);
    if(this.page.invalid||this.page.guardFailure||this.page.requiredURL||this.page.requiredOrigin
      ||this.page.stopped||this.page.operationCancelled)throw new Error('TARGET_CONNECTION_REQUIRED');
    if(this.page.openedPages.length)return this.targetChange(this.actionCompleted);
    if(!this.page.identityCurrent(identity))throw this.page.identityFailure(identity);
    if(identity.bindRoutes)this.page.checkRoutes(identity);
    response.safety=safety;
    return response;
  }
  effectProgress() {
    const page = this.page, start = this.effectStart;
    if (!start) return {};
    const posted = page.inputPosted - start.posted, observed = page.inputAcknowledged - start.acknowledged;
    return {...(page.preparationCount > start.preparations ? {preparation_executed:true} : {}),
      ...(posted ? {input_progress:{stage:'input_delivery',posted,observed}} : {})};
  }
  unknownEffect(stage = this.page.effectStage || 'action') {
    return { error: 'EFFECT_OUTCOME_UNKNOWN', result: { stage, reason: 'response_unavailable', needs_observation: true, ...this.effectProgress() } };
  }
  async executeOperation(request) {
    // The Runtime's source owner changes this mode under the same target gate
    // as AI execution. An old tool request cannot observe a user-owned page.
    if (this.page.userBrowsing && request.user_control !== true) return { error: 'TARGET_NOT_ALLOWED' };
    // Trusted host command; not exposed in the model toolset. It reveals the
    // existing page without inspecting pixels or changing the control barrier.
    if (request.tool_name === 'computer.reveal') {
      try { await this.transport.send('Page.bringToFront'); return { result: { revealed: true } }; }
      catch { return { error: 'TARGET_CONNECTION_REQUIRED' }; }
    }
    const args = request.args || {};
    const privateInput = request.user_control === true;
    const page = this.page;
    page.fullAccess = request.full_access === true;
    page.allowedOrigins = new Set(Array.isArray(request.allowed_origins) ? request.allowed_origins : []);
    page.allowedNavigationURLs = new Set(Array.isArray(request.allowed_navigation_urls) ? request.allowed_navigation_urls.map(redactedNavigationURL) : []);
    if (page.fullAccess || (request.tool_name === 'browser_navigate' && page.allowsURL(args.url))) page.requiredURL = undefined;
    page.privateInput = privateInput;
    const initialEffects = page.effectCount;
    const navigationReceipt=request.script_operation===true&&['browser_navigate','browser_go_back','browser_reload'].includes(request.tool_name);
    const timingOnly=request.script_operation===true&&request.tool_name==='computer.action'&&args.action==='input_sequence'&&Array.isArray(args.events)&&args.events.every(event=>event.type==='wait');
    page.uncertainEffect = false;
    page.effectStage = undefined;
    const dispatched = () => this.actionCompleted || ['browser_navigate', 'browser_go_back', 'browser_reload'].includes(request.tool_name) && page.effectCount > initialEffects;
    try {
      const navigationOptions = ['browser_navigate','browser_go_back','browser_reload'].includes(request.tool_name) ? validateNavigationOptions(args) : undefined;
      if (privateInput) {
        if (!['computer_capture_screenshot', 'computer_click', 'computer_press_key', 'computer_type_text', 'computer_scroll'].includes(request.tool_name)) throw new Error('TARGET_NOT_ALLOWED');
      } else {
        if (request.recovery_observation) {
          if (!['computer_observe', 'computer_capture_screenshot'].includes(request.tool_name)) throw new Error('TARGET_NOT_ALLOWED');
          page.handback();
        }
        if (request.tool_name === 'computer_select_target' && !page.stopped) {
          page.openedPages = [];
          return { result: { selected: true, action_executed: false },
            safety: { level: 'routine', reason_codes: [], safe_to_capture: false, safe_to_send_to_model: false } };
        }
        if (request.tool_name === 'computer.action' && args.action === 'wait') {
          validateBrowserAction(args, false);
          return await this.waitForCondition(request, args);
        }
        // Navigation receipts and pure timers read no old-page content and
        // edit no protected fields. Authority/control checks remain mandatory;
        // content reads and ordinary input retain full privacy scans.
        if(page.invalid||page.guardFailure||page.stopped||page.operationCancelled||page.requiredOrigin||page.requiredURL)throw new Error('TARGET_CONNECTION_REQUIRED');
        if(timingOnly)validateBrowserAction(args,false);
        if(!navigationReceipt&&!timingOnly){
          await this.readObservation(() => page.beginObservation(), 'frame_inventory');
          const before = await this.readObservation(() => page.safety({ authorizedNavigation: request.tool_name === 'browser_navigate' && page.allowsURL(args.url) }), 'safety_scan');
          if (before.level === 'takeover') return this.pause(before, false);
        }
      }
      if (!privateInput && page.openedPages.length) return await this.targetChange(false);
      let result = {}, read;
      const tool = request.tool_name;
      if (tool === 'computer_observe') read = async () => ({observation:await page.observe(args)});
      else if (tool === 'computer_capture_screenshot') { /* Capture only at the boundary below. */ }
      else if (tool === 'computer_wait') {
        const milliseconds = args.milliseconds ?? 0;
        if (!Number.isInteger(milliseconds) || milliseconds < 0 || milliseconds > 30000) throw argumentFailure('milliseconds', 'integer_0_30000');
        await page.delay(milliseconds);
      } else if (tool === 'browser.download_cursor') {
        result = page.downloadCursor();
      } else if (tool === 'browser.wait_for_download') {
        result = await page.waitForDownload(args);
      } else if (tool === 'browser.read_download') {
        if (!page.readDownload) throw new Error('TARGET_CAPABILITY_UNAVAILABLE');
        result = await page.readDownload(args);
      } else if (['browser_navigate', 'browser_go_back', 'browser_reload'].includes(tool)) {
        let url, entryId;
        if (tool === 'browser_navigate') url = args.url;
        else if (tool === 'browser_go_back') {
          const history = await this.transport.send('Page.getNavigationHistory');
          const previous = history.entries[history.currentIndex - 1];
          if (!previous) throw new Error('TARGET_CAPABILITY_UNAVAILABLE');
          url = previous.url; entryId = previous.id;
        } else if (tool === 'browser_reload') url = (await this.transport.send('Page.getFrameTree')).frameTree.frame.url;
        else throw new Error('INVALID_REQUEST');
        const parsed = navigationURL(url);
        if (!privateInput && !page.allowsURL(parsed.href)) return { error: 'TARGET_PERMISSION_REQUIRED', result: { action_executed: false, required_navigation_url: redactedNavigationURL(parsed.href) } };
        const command = tool === 'browser_go_back' ? 'Page.navigateToHistoryEntry' : tool === 'browser_reload' ? 'Page.reload' : 'Page.navigate';
        result = await page.navigate(command, entryId !== undefined ? { entryId } : tool === 'browser_reload' ? {} : { url }, navigationOptions) || {};
        this.actionCompleted = true;
        if (request.script_operation === true) {
          // Navigation has its own acknowledged effect and load boundary. A
          // receipt contains no page content: the next explicit read owns its
          // privacy scan, document lifetime and any observation failure.
          if (page.invalid || page.guardFailure || page.requiredURL || page.requiredOrigin || page.stopped || page.operationCancelled) throw new Error('TARGET_CONNECTION_REQUIRED');
          if (page.openedPages.length) return await this.targetChange(dispatched());
          return { result: { ...result, action_executed: dispatched(), needs_observation: true, observation_invalidated: true, execution_mode: 'background' },
            safety: { level: 'routine', reason_codes: [], safe_to_capture: false, safe_to_send_to_model: false } };
        }
      } else {
        const operation = tool === 'computer.action' ? args : {
          ...args, action: { 'computer_click': 'pointer_click', 'computer_double_click': 'double_click', 'computer_type_text': 'type', 'computer_press_key': 'key', 'computer_scroll': 'scroll', 'computer_drag': 'drag' }[tool],
        };
        if (!operation.action) throw new Error('INVALID_REQUEST');
        validateBrowserAction(operation, privateInput);
        const mapped = operation.frame !== undefined || operation.coordinate_space !== undefined || operation.document_id !== undefined
          ? imageCoordinates(operation, this.frameAnchor, await this.readObservation(() => viewportGeometry(this.transport), 'capture'), `${page.prefix}:${page.revision}`, request.target_id) : operation;
        // Every semantic read uses the same error/observation boundary.
        // Invalid inputs remain rejections; read failures never retire a source.
        if (['read','text','query','table','attribute','source','geometry','selection','capabilities'].includes(mapped.action) || mapped.action==='clipboard'&&mapped.operation!=='write') read = () => page.action(mapped);
        else {
          result = await page.action(mapped);
          this.actionCompleted = page.effectCount > initialEffects;
          if (request.script_operation === true && !privateInput && receiptActions.has(mapped.action)) {
            // Closed delivery facts survive document replacement. No title,
            // URL, page values or arbitrary adapter fields cross this boundary.
            const receipt = {action_executed:dispatched(), needs_observation:true, observation_invalidated:true, execution_mode:'background'};
            for (const key of ['mechanism','completed_events','input_dispatched','preparation_executed','scroll_progress','point','preparation'])
              if (result[key] !== undefined) receipt[key] = result[key];
            return {...(!timingOnly?{[inputReceipt]:true}:{}), result:receipt, safety:{level:'routine',reason_codes:[],safe_to_capture:false,safe_to_send_to_model:false}};
          }
        }
      }
      if (privateInput) return tool === 'computer_capture_screenshot' ? { screenshot: await this.capture() } : { acknowledged: true };
      return await this.observeResult(request, read || (async () => result), dispatched());
    } catch (error) { return await this.operationFailure(error, request, initialEffects); }
  }

  async operationFailure(error, request, initialEffects) {
    const page = this.page, args = request.args || {};
    const dispatched = () => this.actionCompleted || ['browser_navigate', 'browser_go_back', 'browser_reload'].includes(request.tool_name) && page.effectCount > initialEffects;
    const affected = () => page.effectCount > initialEffects;
    if (page.uncertainEffect) return this.unknownEffect();
    if (error.focusRejected) return { error: 'ELEMENT_NOT_ACTIONABLE', result: {
      action_executed: false, needs_observation: false, stage: 'focus', reason: 'not_focusable',
    } };
    if (error.diagnostic) return { error: error.message, result: { action_executed: dispatched(), needs_observation: affected(), diagnostic: error.diagnostic } };
    if (page.guardFailure || page.invalid) return { error: 'TARGET_CONNECTION_REQUIRED', result: { action_executed: dispatched(), needs_observation: affected() } };
    if (page.requiredURL) return { error: 'TARGET_PERMISSION_REQUIRED', result: { action_executed: dispatched(), required_navigation_url: page.requiredURL, needs_observation: true } };
    if (page.requiredOrigin || page.stopped) return this.pause({ level: 'takeover', reason_codes: [page.requiredOrigin ? 'site_permission' : 'user_control'],
      safe_to_capture: false, safe_to_send_to_model: false, ...(page.requiredOrigin ? { required_origin: page.requiredOrigin } : {}) }, dispatched());
    if (page.operationCancelled) return { error: 'TARGET_OBSERVATION_UNAVAILABLE',
      result: { action_executed: dispatched(), needs_observation: true, observation_stage: 'semantic_read' } };
    // Failed viewport validation discards the sample. Check the same
    // observation's privacy latch before returning the failure, without
    // beginning another observation or dispatching a second capture.
    if (error.observationReason === 'viewport_unstable' && !request.user_control) {
      try {
        const safety = await this.readObservation(() => page.safety(), 'safety_scan');
        if (safety.level === 'takeover') return this.pause(safety, dispatched());
      } catch (failure) {
        if (failure.observationReason !== 'viewport_unstable') return this.operationFailure(failure, request, initialEffects);
      }
    }
    if (error.message === 'TARGET_OBSERVATION_UNAVAILABLE') return {
      error: 'TARGET_OBSERVATION_UNAVAILABLE',
      result: { action_executed: dispatched(), needs_observation: true, observation_stage: error.observationStage, ...(error.protocolDiagnostic ? {diagnostic:error.protocolDiagnostic} : {}), ...(['viewport_unstable','reference_not_retained'].includes(error.observationReason) ? {reason:error.observationReason} : {}) },
    };
    if (page.openedPages.length) return await this.targetChange(dispatched());
    if (error instanceof BrowserObservationInvalidated) return {
      error: 'TARGET_OBSERVATION_UNAVAILABLE',
      result: { observation_invalidated: true, reason:error.observationReason, observation_stage:error.observationStage || 'semantic_read', ...(error.invalidation?{invalidation:error.invalidation}:{}), ...(error.waitFacts?{wait:error.waitFacts}:{}), ...(error.protocolDiagnostic?{diagnostic:error.protocolDiagnostic}:{}), action_executed: dispatched(), execution_mode: 'background' },
      safety: { level: 'routine', reason_codes: [], safe_to_capture: false, safe_to_send_to_model: false },
    };
    if (error instanceof BrowserNavigationError) return { error: error.message, result: error.result };
    if (error.message === 'AMBIGUOUS_DOWNLOAD') return { error: error.message, result: { action_executed: false, downloads: error.downloads } };
    if (error.message === 'ELEMENT_NOT_ACTIONABLE') return { error: error.message,
      result: { action_executed: false, needs_observation: affected() || Boolean(error.actionability?.failed_checks?.includes('receives')), preparation_executed: page.preparationCount > (this.effectStart?.preparations ?? page.preparationCount), ...(error.actionability ? {actionability:error.actionability} : {}) } };
    return { error: rejections.has(error.message) ? error.message : affected() ? 'EFFECT_OUTCOME_UNKNOWN' : 'TARGET_ACTION_FAILED',
      result: { action_executed: dispatched(), needs_observation: affected() || error.message === 'STALE_REFERENCE', ...(error.permissionReason === 'extension_file_access' ? { permission_reason: 'extension_file_access', ...(args.url ? { required_navigation_url: redactedNavigationURL(args.url) } : {}) } : {}) } };
  }

  async observeResult(request, read, effectExecuted = false, {metadata: includeMetadata = true} = {}) {
    const page = this.page, tool = request.tool_name, args = request.args || {};
    const needsFrame = tool === 'computer_capture_screenshot' || (tool === 'computer_observe' ? args.screenshot === true : request.script_operation !== true);
    const identity = page.observationIdentity(needsFrame ? undefined : args.root_ref || args.selector?.ref || args.selector?.root_ref);
    if (page.requiredURL) return { error: 'TARGET_PERMISSION_REQUIRED', result: { action_executed: effectExecuted, required_navigation_url: page.requiredURL, needs_observation: true } };
    if (page.openedPages.length) return await this.targetChange(effectExecuted);
    const result = await this.readObservation(async()=>{
      const value=await read();
      if(!needsFrame&&value.scope==='element'&&value.frame_id)page.scopeIdentity(identity,value.frame_id);
      return value;
    }, 'semantic_read', identity);
    identity.bindRoutes=needsFrame||result.url===undefined;
    if(identity.bindRoutes) page.checkRoutes(identity);
    const frame = needsFrame ? await this.readObservation(() => request.live_frame ? this.capturePreview() : this.capture(request.target_id), 'capture') : undefined;
    const metadata = includeMetadata && result.url===undefined ? await this.readObservation(async () => {
      const {frameTree}=await this.transport.send('Page.getFrameTree');
      const sourceFrame=result.frame_id?identity.documents.get(result.frame_id):undefined;
      const sample = await page.inFrame(sourceFrame??{session:this.transport,frame:frameTree.frame},'({url:document.URL,title:document.title})',value=>typeof value?.url==='string'&&typeof value?.title==='string');
      return {url:redactedNavigationURL(sample.url),title:sample.title};
    }, 'metadata') : {};
    if (!page.identityCurrent(identity)) throw page.identityFailure(identity);
    if(identity.bindRoutes) page.checkRoutes(identity);
    if (page.operationCancelled) throw new Error('BROWSER_TOOL_CANCELLED');
    return { [observationRevision]: identity, result: { ...result, ...(frame?.geometry ? {frame_geometry:frame.geometry} : {}), summary: tool === 'computer.action' ? args.action : tool, ...metadata,
      action_executed: effectExecuted, execution_mode: 'background', ...(page.downloads.size ? { downloads: [...page.downloads.values()] } : {}) }, ...(frame ? { screenshot: frame } : {}) };
  }

  async waitForCondition(request, args) {
    const page = this.page;
    const started = Date.now(), timeout = args.timeout_ms ?? 10000;
    const deadline = started + timeout;
    let samples = 0;
    let observationStarted = false, entryValidated = false;
    for (;;) {
      let changed, timer;
      const notification = new Promise(resolve => { changed = resolve; page.listeners.add(changed); });
      try {
        if (page.stopped || page.operationCancelled || page.invalid || page.guardFailure) throw new Error('TARGET_CONNECTION_REQUIRED');
        try {
          samples++;
          // Preparation is part of the caller's explicit wait deadline. Begin
          // only once: a resample must not erase transient privacy evidence.
          if (!observationStarted) {
            observationStarted = true;
            await this.readObservation(() => page.beginObservation(), 'frame_inventory');
          }
          if (!entryValidated) {
            const before = await this.readObservation(() => page.safety(), 'safety_scan');
            if (before.level === 'takeover') return this.pause(before, false);
            entryValidated = true;
          }
          if (page.openedPages.length) return await this.targetChange(false);
          let response = await this.observeResult(request, () => page.conditionState(args.selector, args), false, {metadata:false});
          await page.releaseInput();
          if(response[observationRevision]!==undefined) response=await this.publishObservation(response);
          if (response.safety?.level === 'takeover' || response.result?.target_changed || response.error
            || response.result?.state !== 'timeout' || Date.now() >= deadline) {
            if (response.result?.state) Object.assign(response.result, {requested_state:args.state ?? 'visible', timeout_ms:timeout, elapsed_ms:Date.now()-started, samples});
            response[inputReleased] = true;
            return response;
          }
        } catch (error) {
          // Only typed document or temporary query-candidate evidence discards a sample.
          // The same selector, permission scope and original deadline remain.
          if(error instanceof BrowserObservationInvalidated)error.waitFacts={requested_state:args.state??'visible',timeout_ms:timeout,elapsed_ms:Date.now()-started,samples};
          const invalidated = error instanceof BrowserObservationInvalidated;
          if (!invalidated || page.stopped || page.operationCancelled || page.requiredURL || page.requiredOrigin
            || page.invalid || page.guardFailure || Date.now() >= deadline) throw error;
        }
        await Promise.race([notification, new Promise(resolve => { timer = setTimeout(resolve, Math.min(100, Math.max(0, deadline - Date.now()))); })]);
      } finally { clearTimeout(timer); page.listeners.delete(changed); }
    }
  }
}
