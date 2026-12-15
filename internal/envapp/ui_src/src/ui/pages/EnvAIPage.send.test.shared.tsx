import { DownloadContext } from '../downloads/DownloadContext';
import { createDownloadManager } from '../downloads/createDownloadManager';
import { render } from 'solid-js/web';
import { Show, createEffect, createSignal, onCleanup, type JSX } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFlowerComposerDraftCoordinator } from '../../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { EnvAIPage, type EnvAIPageProps } from './EnvAIPage';
import { resolveUIStorage } from '../services/uiStorage';
import { bindSessionHTTP } from '../services/sessionHTTP';
import { automationFileNavigation } from '../automation/automationFiles';
import type { Run } from '../automation/api';
import { AutomationRunCanvas } from '../automation/AutomationRunCanvas';
import { automationText } from '../automation/messages';
import { expectThemeImport } from '../flower/themeImportDelivery';
import { themeImportFilename } from '../flower/themeImportRequest';
import { useTerminalPreferences } from '../services/terminalPreferences';
import { useThemeDocumentInstaller } from '../services/installThemeDocument';
import { terminalPresetDocument } from '../services/terminalThemeDocument';
import { TERMINAL_THEME_DEFINITIONS } from '@floegence/floeterm-terminal-web/semantic';
import { FloeProvider } from '@floegence/floe-webapp-core';
import { exportRedevenPreset, redevenShellPresets } from '../../../../../../desktop/src/shared/appearanceFields';
import { personalValue } from '../services/personalUI';
import { personalUIFixture } from '../../test/personalUIFixture';
import { themeStudioPresets } from '../../../../../settings_ui/src/themeStudio';

const mocks = vi.hoisted(() => {
  const state: {
    omitReadState: boolean;
    currentItems: unknown[] | null;
    currentInteractions: unknown[];
    readinessSnapshot: () => Record<string, unknown>;
    setReadinessSnapshot: (snapshot: Record<string, unknown>) => void;
    settingsGate: Promise<void> | null;
    environmentRevision: () => number;
    setEnvironmentRevision: (value: number) => void;
    resourcePhase: () => 'ready' | 'revalidating' | 'denied';
    setResourcePhase: (value: 'ready' | 'revalidating' | 'denied') => void;
    resourceGeneration: () => number;
    setResourceGeneration: (value: number) => void;
  } = {
    omitReadState: false,
    currentItems: null,
    currentInteractions: [],
    readinessSnapshot: () => ({ state: 'ready', reason_code: '', retryable: false, safe_to_retry: false }),
    setReadinessSnapshot: () => undefined,
    settingsGate: null,
    environmentRevision: () => 0,
    setEnvironmentRevision: () => undefined,
    resourcePhase: () => 'ready',
    setResourcePhase: () => undefined,
    resourceGeneration: () => 0,
    setResourceGeneration: () => undefined,
  };
  const readStatus = (lastMessageAtUnixMs: number, _waitingPromptID = '') => {
    const activityRevision = lastMessageAtUnixMs;
    const snapshot = { activity_revision: activityRevision };
    return {
      is_unread: false,
      snapshot,
      ...(!state.omitReadState ? {
        read_state: {
          last_seen_activity_revision: activityRevision,
        },
      } : {}),
    };
  };
  const currentItemsMock = vi.fn(async ({ threadId }: { threadId: string }): Promise<unknown[]> => [{
    id: `assistant-${threadId}`,
    turn_id: `turn-${threadId}`,
    run_id: `run-${threadId}`,
    ordinal: 1,
    kind: 'assistant',
    text: `Transcript for ${threadId}`,
    created_at: '1970-01-01T00:00:10Z',
  }]);
  const fetchLocalApiJSONMock = vi.fn(async (url: string, init?: RequestInit): Promise<Record<string, unknown>> => {
    if (url === '/_redeven_proxy/api/ai/conversation_preferences') {
      return { revision: 0, reasoning_by_model: {} };
    }
    if (url === '/_redeven_proxy/api/ai/storage-generation' && init?.method === 'GET') {
      return { storage_generation: 'b'.repeat(32) };
    }
    if (url === '/_redeven_proxy/api/ai/readiness') {
      return { state: 'ready', reason_code: '', retryable: false, safe_to_retry: false };
    }
    if (url.includes('/_redeven_proxy/api/settings')) {
      await state.settingsGate;
      return {
        ai: {
          current_model_id: 'openai/gpt-5.2',
          permission_type: 'approval_required',
          providers: [{
            id: 'openai',
            name: 'OpenAI',
            type: 'openai',
            models: [{ model_name: 'gpt-5.2', input_modalities: ['text'] }],
          }],
        },
        ai_secrets: {
          provider_api_key_set: { openai: true },
          web_search_provider_api_key_set: {},
        },
      };
    }
    if (url.includes('/_redeven_proxy/api/ai/models')) {
      return {
        current_model: 'openai/gpt-5.2',
        directory: {
          models: [{ id: 'openai/gpt-5.2', label: 'OpenAI / gpt-5.2', source: 'runtime_config', state: 'ready', provider_id: 'openai', provider_name: 'OpenAI', provider_type: 'openai', model_name: 'gpt-5.2', input_modalities: ['text'] }],
          sources: [{ id: 'openai', kind: 'runtime_config', state: 'ready' }],
        },
      };
    }
    if (url.includes('/_redeven_proxy/api/ai/threads/') && url.includes('/live/events') && (!init || init.method === 'GET')) {
      return { events: [], next_cursor: 0, retained_from_seq: 1 };
    }
    if (/\/_redeven_proxy\/api\/ai\/threads\/[^/?]+(?:\/history)?$/u.test(url) && (!init || init.method === 'GET' || init.method === 'POST' && url.endsWith('/history'))) {
      const match = /\/_redeven_proxy\/api\/ai\/threads\/([^/?]+)(?:\/history)?$/u.exec(url);
      const threadID = decodeURIComponent(match?.[1] ?? 'thread-1');
      const pendingInput = state.currentInteractions.find((value) => (
        value && typeof value === 'object' && (value as Record<string, unknown>).kind === 'input'
      )) as Record<string, unknown> | undefined;
      const waitingPromptID = String(pendingInput?.id ?? '').trim();
      const items = state.currentItems ?? await currentItemsMock({ threadId: threadID });
      const active = items.some((item) => (
        item && typeof item === 'object' && (item as Record<string, unknown>).live === true
      ));
      const latestLiveItem = [...items].reverse().find((item) => (
        item && typeof item === 'object' && (item as Record<string, unknown>).live === true
      )) as Record<string, unknown> | undefined;
      const activeRunID = String(
        pendingInput?.run_id
        ?? latestLiveItem?.run_id
        ?? `run-${threadID}`,
      ).trim();
      const thread = {
        thread_id: threadID,
        title: 'Loaded Env Flower thread',
        title_status: 'ready', title_generation: 2,
        model_id: 'openai/gpt-5.2',
        run_status: waitingPromptID || active ? 'running' : 'success',
        working_dir: '/workspace/env-flower',
        created_at_unix_ms: 1,
        updated_at_unix_ms: 2,
        read_status: readStatus(2_000, waitingPromptID),
        ...((waitingPromptID || active) ? {
          active_run_id: activeRunID,
          run_progress: {
            run_id: activeRunID,
            turn_id: `turn-${threadID}`,
            phase: active ? 'streaming' : 'waiting_response',
          },
        } : {}),
      };
      return {
        thread,
        current: {
          thread_id: threadID,
          view_version: 1,
          activity: waitingPromptID || active ? 'active' : 'idle',
          turn_id: `turn-${threadID}`,
          ...((waitingPromptID || active) ? { run_id: activeRunID } : {}),
          ...((waitingPromptID || active) ? { run_progress: { phase: active ? 'streaming' as const : 'waiting_response' as const } } : {}),
          ...(!active && !waitingPromptID ? { last_outcome: 'completed' } : {}),
          items,
          interactions: state.currentInteractions,
        },
      };
    }
    if (url.includes('/_redeven_proxy/api/ai/threads?')) {
      return { threads: [{ thread_id: 'thread-1', title: 'Env Flower history', title_status: 'ready', title_generation: 1, model_id: 'openai/gpt-5.2', run_status: 'success', working_dir: '/workspace/env-flower', created_at_unix_ms: 1, updated_at_unix_ms: 2, read_status: readStatus(2_000) }] };
    }
    if (url.includes('/_redeven_proxy/api/ai/threads/') && init?.method === 'POST' && url.endsWith('/read')) {
      return { read_status: readStatus(2_000) };
    }
    if (url.includes('/_redeven_proxy/api/ai/threads/') && url.endsWith('/turns') && init?.method === 'POST') {
      const body = typeof init.body === 'string'
        ? JSON.parse(init.body) as { input?: { turn_id?: string } }
        : {};
      return { turn_id: body.input?.turn_id, run_id: 'run-1', kind: 'start' };
    }
    if (url.endsWith('/_redeven_proxy/api/ai/turns') && init?.method === 'POST') {
      const body = typeof init.body === 'string'
        ? JSON.parse(init.body) as { create?: { client_request_id?: string }; input?: { text?: string } }
        : {};
      return {
        client_request_id: body.create?.client_request_id,
        thread_id: `th_${'6'.repeat(24)}`,
        turn_id: `turn_${'7'.repeat(24)}`,
        run_id: `run_${'8'.repeat(24)}`,
        kind: 'start',
        current: {
          thread_id: `th_${'6'.repeat(24)}`,
          view_version: 1,
          activity: 'active',
          turn_id: `turn_${'7'.repeat(24)}`,
          run_id: `run_${'8'.repeat(24)}`,
          run_progress: { phase: 'preparing' as const },
          items: [{
            id: `user:${body.create?.client_request_id ?? ''}`,
            turn_id: `turn_${'7'.repeat(24)}`,
            run_id: `run_${'8'.repeat(24)}`,
            kind: 'user',
            text: String(body.input?.text ?? ''),
          }],
          queue: [],
          interactions: [],
        },
      };
    }
    if (url.includes('/_redeven_proxy/api/ai/threads') && init?.method === 'POST') {
      return { thread: { thread_id: 'thread-new', title: 'New Env Flower chat', title_status: 'ready', title_generation: 1, model_id: 'openai/gpt-5.2', run_status: 'running', working_dir: '/workspace/env-flower', created_at_unix_ms: 3, updated_at_unix_ms: 4, read_status: readStatus(4_000) } };
    }
    if (url.includes('/_redeven_proxy/api/ai/provider_bundle')) {
      return {};
    }
    return {};
  });

  const sendUserTurnMock = vi.fn(async (request: { input?: { turnId?: string } }) => ({
    turnId: String(request.input?.turnId ?? '').trim(),
    runId: 'run-1',
    kind: 'start',
  }));
  const subscribeThreadMock = vi.fn(async (_input: { threadId: string }) => ({ runId: 'run-subscribe' }));
  const openFileBrowserAtPathMock = vi.fn(async (..._args: unknown[]) => undefined);
  const openFilePreviewMock = vi.fn(async (..._args: unknown[]) => undefined);
  const consumeAIThreadFocusRequestMock = vi.fn(() => undefined);
  const openSettingsMock = vi.fn();
  const notificationMock = {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
  };

  return {
    consumeAIThreadFocusRequestMock,
    fetchLocalApiJSONMock,
    currentItemsMock,
    openFileBrowserAtPathMock,
    openFilePreviewMock,
    notificationMock,
    openSettingsMock,
    sendUserTurnMock,
    state,
    subscribeThreadMock,
  };
});

function deferred<T>(): Readonly<{ promise: Promise<T>; resolve: (value: T) => void }> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

vi.mock('@floegence/floe-webapp-core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core')>(),
  cn: (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(' '),
  useNotification: () => mocks.notificationMock,
}));

vi.mock('@floegence/floe-webapp-core/icons', async () => {
  const actual = await vi.importActual<typeof import('@floegence/floe-webapp-core/icons')>('@floegence/floe-webapp-core/icons');
  const Icon = (props: any) => <span data-icon class={props.class} />;
  return {
    ...actual,
    AlertTriangle: Icon,
    ArrowUp: Icon,
    Bot: Icon,
    Check: Icon,
    ChevronDown: Icon,
    ChevronLeft: Icon,
    Code: Icon,
    Copy: Icon,
    FileText: Icon,
    Folder: Icon,
    FolderOpen: Icon,
    GitBranch: Icon,
    GripVertical: Icon,
    MoreHorizontal: Icon,
    Pencil: Icon,
    Pin: Icon,
    Plus: Icon,
    Refresh: Icon,
    Search: Icon,
    Send: Icon,
    Settings: Icon,
    Shield: Icon,
    Sparkles: Icon,
    Terminal: Icon,
    Trash: Icon,
    X: Icon,
    Zap: Icon,
  };
});

vi.mock('@floegence/floe-webapp-core/ui', async () => ({
  ...await vi.importActual<typeof import('@floegence/floe-webapp-core/ui')>('@floegence/floe-webapp-core/ui'),
  createFloatingPresence: (options: { open: () => boolean }) => ({
    mounted: () => Boolean(options.open()),
    exiting: () => false,
    state: () => (options.open() ? 'entered' : 'exited'),
  }),
  Button: (props: any) => {
    const Icon = props.icon;
    return (
      <button type="button" class={props.class} aria-label={props['aria-label']} title={props.title}
        data-model-source-action={props['data-model-source-action']} disabled={props.disabled} onClick={props.onClick}>
        {Icon ? <Icon /> : null}
        {props.children}
      </button>
    );
  },
  Checkbox: (props: any) => (
    <input type="checkbox" checked={!!props.checked} disabled={props.disabled} onChange={(event) => props.onChange?.((event.currentTarget as HTMLInputElement).checked)} />
  ),
  Dialog: (props: any) => {
    createEffect(() => props.onPresenceChange?.(Boolean(props.open)));
    return <Show when={props.open}><div role="dialog"><button type="button" aria-label={props.closeLabel} onClick={() => props.onOpenChange?.(false)} />{props.children}</div></Show>;
  },
  Input: (props: any) => <input class={props.class} value={props.value} placeholder={props.placeholder} onInput={props.onInput} disabled={props.disabled} />,
  ProcessingIndicator: (props: any) => <span class={props.class}>{props.status}</span>,
  Select: (props: any) => (
    <select class={props.class} value={props.value} disabled={props.disabled} onChange={(event) => props.onChange?.((event.currentTarget as HTMLSelectElement).value)}>
      {(props.options ?? []).map((option: any) => <option value={option.value}>{option.label}</option>)}
    </select>
  ),
  SurfaceFloatingLayer: (props: any) => {
    const { children, layerRef, position, class: className, style, ...rest } = props;
    return (
      <div
        ref={(node) => layerRef?.(node)}
        class={className}
        style={{ ...(style ?? {}), left: `${position?.x ?? 0}px`, top: `${position?.y ?? 0}px` }}
        {...rest}
      >
        {children}
      </div>
    );
  },
  Tag: (props: any) => <span class={props.class}>{props.children}</span>,
}));

vi.mock('../services/localApi', () => ({
  readApiJSONResponse: vi.fn(async (response: Response) => ({
    data: (await response.json()).data, status: response.status, headers: response.headers,
  })),
  prepareLocalApiRequestInit: vi.fn(async (init: RequestInit) => init),
  fetchLocalApiJSON: mocks.fetchLocalApiJSONMock,
  fetchLocalApiJSONResponse: vi.fn(async (url: string, init?: RequestInit) => ({
    data: await mocks.fetchLocalApiJSONMock(url, init),
    headers: new Headers(),
    status: 200,
  })),
  LocalApiError: class LocalApiError extends Error {
    readonly code: string;
    readonly data: unknown;

    constructor(args: Readonly<{ message: string; code?: string; data?: unknown }>) {
      super(args.message);
      this.name = 'LocalApiError';
      this.code = args.code ?? '';
      this.data = args.data;
    }
  },
}));

vi.mock('@floegence/floe-webapp-protocol', () => ({
  useProtocol: () => ({ session: () => null }),
}));

vi.mock('../protocol/redeven_v1', () => ({
  useRedevenRpc: () => ({
    fs: {
      getPathContext: async () => ({
        agentHomePathAbs: '/home/demo',
        homePathAbs: '/home/demo',
        defaultRootId: 'workspace',
        roots: [{ id: 'workspace', label: 'Workspace', pathAbs: '/workspace/env-flower', kind: 'custom', permissions: { read: true, write: true } }],
      }),
      list: async () => ({ entries: [] }),
    },
    ai: {
      sendUserTurn: mocks.sendUserTurnMock,
      subscribeThread: mocks.subscribeThreadMock,
    },
  }),
}));

vi.mock('./EnvContext', () => ({
  useEnvContext: () => ({
    settingsSeq: () => 0,
    resourceCacheAccess: () => ({ phase: mocks.state.resourcePhase(), generation: mocks.state.resourceGeneration() }),
    env_id: () => 'env-1',
    env: () => {
      mocks.state.environmentRevision();
      return {
        name: 'Demo Env',
        permissions: {
          can_read: true,
          can_write: true,
          can_execute: true,
          can_admin: true,
          is_owner: true,
        },
      };
    },
    aiReadinessController: {
      snapshot: () => mocks.state.readinessSnapshot(),
      loading: () => false,
      retryPending: () => false,
      busyStartedAt: () => null,
      startupElapsedMs: () => null,
      longStartupReadySequence: () => 0,
      refresh: async () => mocks.state.readinessSnapshot(),
      retry: async () => mocks.state.readinessSnapshot(),
      pause: () => undefined,
      resume: async () => mocks.state.readinessSnapshot(),
      dispose: () => undefined,
    },
    aiThreadFocusRequest: () => null,
    consumeAIThreadFocusRequest: mocks.consumeAIThreadFocusRequestMock,
    openFileBrowserAtPath: mocks.openFileBrowserAtPathMock,
    openFilePreview: mocks.openFilePreviewMock,
    openFlowerMessageFile: async ({ path, action, kind }: { path: string; action: string; kind?: string }) => {
      if (action === 'preview') await mocks.openFilePreviewMock({id:path,name:path.split('/').pop(),path,type:'file'},{focus:true,reusePolicy:'same_file_or_create'});
      else await mocks.openFileBrowserAtPathMock(kind === 'directory' ? path : path.slice(0,path.lastIndexOf('/')) || '/', {openStrategy:'focus_latest_or_create'});
    },
    openSettings: mocks.openSettingsMock,
  }),
}));

vi.mock('../i18n', async () => {
  const { createTestI18nHelpers } = await import('../i18n/locales/testDictionaries');
  const fallback = createTestI18nHelpers('en-US');
  const messages: Record<string, string> = {
    'common.actions.cancel': 'Cancel',
    'common.actions.refresh': 'Refresh',
    'common.actions.retry': 'Retry',
    'common.actions.settings': 'Settings',
    'common.actions.stop': 'Stop',
    'chatChrome.thinkingEllipsis': 'Mock thinking...',
    'flowerSurface.chat.modelStatusStreaming': 'Mock thinking...',
    'flowerSurface.threadList.copyThreadID': 'Mock copy thread ID',
    'flowerSurface.threadList.copyWorkingDirectory': 'Mock copy working directory',
    'flowerSurface.threadList.fork': 'Mock fork',
    'flowerSurface.threadList.pin': 'Mock pin conversation',
    'flowerSurface.threadList.rename': 'Mock rename',
    'flowerChat.composer.describePlaceholder': 'Describe what you need',
    'flowerChat.composer.launchTurn': 'Send message',
    'flowerChat.composer.typeMessagePlaceholder': 'Message Flower',
    'flowerChat.model.label': 'Model',
    'flowerChat.router.currentEnvHandler': 'Using this environment',
    'flowerChat.router.currentEnvSource': 'Current environment',
    'flowerChat.router.conversationsAria': 'Flower conversations',
    'flowerChat.router.conversationsTitle': 'Conversations',
    'flowerChat.router.enterMessageBeforeSending': 'Enter a message before sending.',
    'flowerChat.router.envLocalSubtitle': 'Environment-local Flower',
    'flowerChat.router.failedToCreateChat': 'Failed to create Flower chat.',
    'flowerChat.router.handlerBlockedTitle': 'Flower needs attention',
    'flowerChat.router.handlerStartFailedTitle': 'Flower could not start',
    'flowerChat.router.handlerStillStarting': 'Flower is still starting',
    'flowerChat.router.missingThreadID': 'Missing thread id.',
    'flowerChat.router.newChat': 'New chat',
    'flowerChat.router.noConversations': 'No conversations yet',
    'flowerChat.router.searchConversations': 'Search conversations',
    'flowerChat.router.selectModelBeforeChat': 'Select a Flower model before starting a chat.',
    'flowerChat.sidebar.contextMenu.copied': 'Mock {label} copied',
    'flowerChat.sidebar.contextMenu.copyThreadId': 'Mock copy thread ID',
    'flowerChat.sidebar.contextMenu.copyWorkingDirectory': 'Mock copy working directory',
    'flowerChat.sidebar.contextMenu.fork': 'Mock fork',
    'flowerChat.sidebar.contextMenu.label': 'Mock actions for {title}',
    'flowerChat.sidebar.contextMenu.pin': 'Mock pin conversation',
    'flowerChat.sidebar.contextMenu.rename': 'Mock rename',
    'flowerChat.sidebar.contextMenu.threadIdLabel': 'Mock thread ID',
    'flowerChat.sidebar.contextMenu.unpin': 'Mock unpin conversation',
    'flowerChat.sidebar.contextMenu.workingDirectoryLabel': 'Mock working directory',
    'flowerChat.sidebar.description': 'Mock stable conversation order',
    'flowerChat.sidebar.groups.older': 'Mock older',
    'flowerChat.sidebar.groups.thisWeek': 'Mock this week',
    'flowerChat.sidebar.groups.today': 'Mock today',
    'flowerChat.sidebar.groups.yesterday': 'Mock yesterday',
    'flowerChat.sidebar.pinnedBadge': 'Mock pinned',
    'flowerChat.sidebar.pinnedGroup': 'Mock pinned group',
    'flowerChat.sidebar.rename.nameLabel': 'Mock name',
    'flowerChat.sidebar.rename.title': 'Mock rename conversation',
    'flowerChat.sidebar.save': 'Mock save',
    'flowerChat.sidebar.saving': 'Mock saving...',
    'flowerChat.sidebar.status.done': 'Mock done',
    'flowerChat.sidebar.status.failed': 'Mock failed',
    'flowerChat.sidebar.status.idle': 'Mock idle',
    'flowerChat.sidebar.status.readOnly': 'Mock read only',
    'flowerChat.sidebar.status.running': 'Mock running',
    'flowerChat.sidebar.status.waitingApproval': 'Mock waiting approval',
    'flowerChat.sidebar.status.waitingInput': 'Mock waiting input',
    'flowerChat.sidebar.time.days': 'Mock {count}d',
    'flowerChat.sidebar.time.hours': 'Mock {count}h',
    'flowerChat.sidebar.time.minutes': 'Mock {count}m',
    'flowerChat.sidebar.time.now': 'Mock now',
    'flowerChat.sidebar.untitledChat': 'Mock new chat',
    'flowerChat.sidebar.unread': 'Mock unread',
    'flowerChat.sidebar.working': 'Mock working',
  };
  return {
    useI18n: () => ({
      ...fallback,
      t: (key: any, params?: any) => {
        const message = messages[key];
        if (!message) return fallback.t(key, params);
        return message.replace(/\{([A-Za-z0-9_]+)\}/g, (token, name) => (
          params?.[name] === undefined ? token : String(params[name])
        ));
      },
      snapshot: () => ({ preference: 'en-US', resolved_locale: 'en-US', source: 'system', system_candidates: ['en-US'] }),
      locale: () => 'en-US',
      localePreference: () => 'en-US',
      source: () => 'browser',
      setLocalePreference: async () => undefined,
    }),
  };
});

async function flush(): Promise<void> {
  await Promise.resolve();
  if (typeof requestAnimationFrame === 'function') {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
}

async function selectHistoryThread(host: HTMLElement, threadID = 'thread-1') {
  host.querySelector<HTMLButtonElement>(`[data-thread-id="${threadID}"] button`)!.click();
  await vi.waitFor(() => {
    expect(host.querySelector('main')?.getAttribute('data-flower-selected-thread-id')).toBe(threadID);
    expect(host.querySelector('main')?.hasAttribute('data-flower-pending-thread-id')).toBe(false);
    expect(host.querySelector('main')?.getAttribute('data-flower-selected-thread-loading')).toBe('false');
  });
}

async function renderPage(waitForSurface = true, props: Partial<EnvAIPageProps> = {}, wrap?: (page: (extra: Partial<EnvAIPageProps>) => JSX.Element) => JSX.Element) {
  const host = document.createElement('div');
  if (wrap) host.style.cssText = 'width:100%;height:800px;display:flex;position:relative';
  const draftCoordinator = createFlowerComposerDraftCoordinator();
  document.body.appendChild(host);
  // Match the Shell-owned session transport. These cases drive current views
  // through HTTP fixtures; the workspace stream stays connected until disposal.
  const unbindSession = bindSessionHTTP({
    fetch: async (input, init) => new Response(JSON.stringify({
      ok: true,
      data: await mocks.fetchLocalApiJSONMock(input instanceof Request ? input.url : String(input), init),
    }), { headers: { 'Content-Type': 'application/json' } }),
    events: async function* (_input, options) {
      const baseline = await mocks.fetchLocalApiJSONMock('/_redeven_proxy/api/ai/threads?limit=25', { method: 'GET', signal: options?.signal });
      yield { data: JSON.stringify({ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: baseline.threads }) };
      await new Promise<void>((resolve) => {
        if (options?.signal?.aborted) resolve();
        else options?.signal?.addEventListener('abort', () => resolve(), { once: true });
      });
    },
  });
  const content = (extra: Partial<EnvAIPageProps>) => <EnvAIPage {...props} {...extra} draftCoordinator={draftCoordinator} />;
  const disposeSurface = render(() => (
    <DownloadContext.Provider value={createDownloadManager({})}>{wrap ? wrap(content) : content({})}</DownloadContext.Provider>
  ), host);
  const dispose = () => { disposeSurface(); unbindSession(); };
  if (waitForSurface) {
    // Settings, handler resolution, and thread bootstrap now settle through
    // separate async boundaries. Wait for the observable model control instead
    // of assuming a fixed number of microtasks.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await flush();
      const modelLabel = host.querySelector('.flower-model-reasoning-model-label')?.textContent?.trim();
      const submitButton = host.querySelector<HTMLButtonElement>('button.flower-composer-submit');
      if (modelLabel && submitButton && !submitButton.disabled) break;
    }
  }
  return { host, dispose, draftCoordinator };
}

function mockCurrentItems(items: unknown[]) {
  mocks.state.currentItems = items.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    const turnID = String(record.turn_id ?? '').trim();
    return {
      ...record,
      run_id: String(record.run_id ?? `run-${turnID || 'fixture'}`).trim(),
      ordinal: Math.max(1, Math.floor(Number(record.ordinal) || index + 1)),
    };
  });
}

export function registerEnvAIPageSendTests() {
  describe('EnvAIPage FlowerSurface integration', () => {
    beforeEach(() => {
      mocks.fetchLocalApiJSONMock.mockClear();
      mocks.sendUserTurnMock.mockClear();
      mocks.subscribeThreadMock.mockClear();
      mocks.currentItemsMock.mockClear();
      mocks.openFileBrowserAtPathMock.mockClear();
      mocks.openFilePreviewMock.mockClear();
      mocks.notificationMock.error.mockClear();
      mocks.notificationMock.info.mockClear();
      mocks.notificationMock.success.mockClear();
      mocks.consumeAIThreadFocusRequestMock.mockClear();
      mocks.openSettingsMock.mockClear();
      mocks.state.currentItems = null;
      mocks.state.currentInteractions = [];
      mocks.state.omitReadState = false;
      mocks.state.settingsGate = null;
      const [environmentRevision, setEnvironmentRevision] = createSignal(0);
      mocks.state.environmentRevision = environmentRevision;
      mocks.state.setEnvironmentRevision = setEnvironmentRevision;
      const [resourcePhase, setResourcePhase] = createSignal<'ready' | 'revalidating' | 'denied'>('ready');
      mocks.state.resourcePhase = resourcePhase;
      mocks.state.setResourcePhase = setResourcePhase;
      const [resourceGeneration, setResourceGeneration] = createSignal(0);
      mocks.state.resourceGeneration = resourceGeneration;
      mocks.state.setResourceGeneration = setResourceGeneration;
      const [readinessSnapshot, setReadinessSnapshot] = createSignal<Record<string, unknown>>({
        state: 'ready', reason_code: '', retryable: false, safe_to_retry: false,
      });
      mocks.state.readinessSnapshot = readinessSnapshot;
      mocks.state.setReadinessSnapshot = setReadinessSnapshot;
    });

    afterEach(() => {
      document.body.innerHTML = '';
    });

    it('forwards companion placement and actions while runtime preparation blocks the conversation', async () => {
      mocks.state.setReadinessSnapshot({ state: 'blocked', reason_code: 'temporarily_blocked', retryable: true, safe_to_retry: true });
      const [open, setOpen] = createSignal(false);
      const { host, dispose } = await renderPage(false, {
        presentation: 'companion', companionRegionID: 'env-page-companion',
        get companionOpen() { return open(); }, get engaged() { return open(); },
        onCompanionOpenRequest: () => setOpen(true),
        get headerTrailingActions() { return <button onClick={() => setOpen(false)}>Collapse Flower</button>; },
      });
      try {
        const compact = host.querySelector<HTMLButtonElement>('.flower-companion-readiness')!;
        expect(compact.getAttribute('aria-controls')).toBe('env-page-companion');
        expect(host.querySelector('.ai-readiness-surface')).toBeNull();
        compact.click();
        await vi.waitFor(() => expect(host.querySelector('.ai-readiness-surface')).not.toBeNull());
        host.querySelector<HTMLButtonElement>('.flower-readiness-header-actions button')!.click();
        expect(host.querySelector('.flower-companion-readiness')).not.toBeNull();
        expect(host.querySelector('.ai-readiness-surface')).toBeNull();
        expect(mocks.sendUserTurnMock).not.toHaveBeenCalled();
      } finally { dispose(); }
    });

    it.each([
      { route: 'local_host' as const, actions: [] },
      { route: 'remote_desktop' as const, actions: ['local_settings', 'remote_settings'] },
      { route: undefined, actions: [] },
    ])('offers setup destinations for the $route session', async ({ route, actions }) => {
      const original = mocks.fetchLocalApiJSONMock.getMockImplementation()!;
      const originalContext = window.redevenDesktopSessionContext;
      const originalShell = window.redevenDesktopShell;
      const openDesktopSettings = vi.fn(async () => undefined);
      const openWindow = vi.fn(async () => undefined);
      if (route) {
        window.redevenDesktopSessionContext = {
          getSnapshot: () => ({
            local_environment_id: 'env-1',
            renderer_storage_scope_id: 'env-1',
            target_route: route,
          }),
          notifyAppReady: () => undefined,
        };
        window.redevenDesktopShell = { openFlowerSettings: openDesktopSettings, openWindow };
      } else {
        delete window.redevenDesktopSessionContext;
        delete window.redevenDesktopShell;
      }
      mocks.fetchLocalApiJSONMock.mockImplementation(async (url, init) => {
        if (url.includes('/api/settings')) return { ai: null, ai_secrets: {} };
        if (url.includes('/api/ai/models')) return { directory: { models: [], sources: [] } };
        if (url.includes('/api/ai/threads?')) return { threads: [] };
        return original(url, init);
      });
      const { host, dispose } = await renderPage(false);
      try {
        await vi.waitFor(() => expect(host.querySelector('.flower-setup-welcome')).toBeTruthy());
        const welcome = host.querySelector('.flower-setup-welcome')!;
        expect([...welcome.querySelectorAll('[data-model-source-action]')]
          .map(action => action.getAttribute('data-model-source-action'))).toEqual(actions);
        if (route === 'remote_desktop') {
          const desktopAction = welcome.querySelector<HTMLButtonElement>('[data-model-source-action="local_settings"]')!;
          expect(desktopAction.textContent).toContain('Desktop settings');
          expect(desktopAction.title).toBe('Configure in Desktop Flower settings');
          desktopAction.click();
          await vi.waitFor(() => expect(openDesktopSettings).toHaveBeenCalledOnce());
          welcome.querySelector<HTMLButtonElement>('[data-model-source-action="remote_settings"]')!.click();
          await vi.waitFor(() => expect(mocks.openSettingsMock).toHaveBeenCalledWith('ai', {
            origin: { kind: 'flower', returnSurfaceId: 'ai' },
          }));
        } else {
          const editor = host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
          editor.value = 'Keep this conversation draft';
          editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
          expect(welcome.querySelectorAll('.flower-setup-action')).toHaveLength(1);
          welcome.querySelector<HTMLButtonElement>('.flower-setup-action')!.click();
          await vi.waitFor(() => expect(host.querySelector('.flower-settings-providers-section')).toBeTruthy());
          const settingsPanel = host.querySelector<HTMLElement>('[data-flower-panel="settings"]')!;
          expect(settingsPanel.hidden).toBe(false);
          expect(openDesktopSettings).not.toHaveBeenCalled();
          expect(openWindow).not.toHaveBeenCalled();
          expect(welcome.textContent).not.toContain('remote environment');
          expect(mocks.openSettingsMock).not.toHaveBeenCalled();
          document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close"]')!.click();
          expect(host.querySelector('[data-flower-panel="settings"]')?.hasAttribute('hidden')).toBe(true);
          expect(host.querySelector('.flower-composer textarea')).toBe(editor);
          expect(editor.value).toBe('Keep this conversation draft');
        }
      } finally {
        dispose();
        mocks.fetchLocalApiJSONMock.mockImplementation(original);
        if (originalContext) window.redevenDesktopSessionContext = originalContext;
        else delete window.redevenDesktopSessionContext;
        if (originalShell) window.redevenDesktopShell = originalShell;
        else delete window.redevenDesktopShell;
      }
    });

    it('rereads the local directory when the connection authorization generation changes', async () => {
      const original = mocks.fetchLocalApiJSONMock.getMockImplementation()!;
      const oldRead = deferred<Awaited<ReturnType<typeof original>>>();
      let directoryReads = 0;
      mocks.fetchLocalApiJSONMock.mockImplementation(async (url, init) => {
        const response = await original(url, init);
        if (!url.includes('/api/ai/models')) return response;
        if (++directoryReads === 1) return oldRead.promise;
        return response;
      });
      const { host, dispose } = await renderPage(false);
      try {
        for (let attempt = 0; attempt < 30 && directoryReads === 0; attempt++) await flush();
        expect(directoryReads).toBe(1);
        mocks.state.setResourceGeneration(1);
        for (let attempt = 0; attempt < 30 && directoryReads < 2; attempt++) await flush();
        expect(directoryReads).toBeGreaterThanOrEqual(2);
        oldRead.resolve(await original('/_redeven_proxy/api/ai/models'));
        await flush();
        expect(host.querySelector('.flower-model-reasoning-model-label')?.textContent).toContain('gpt-5.2');
        if (!host.querySelector('button.flower-model-reasoning-model-trigger')) host.querySelector<HTMLButtonElement>('.flower-composer-more-button')?.click();
        await flush();
        expect(document.querySelector('button.flower-model-reasoning-model-trigger')?.hasAttribute('aria-busy')).toBe(false);
      } finally { dispose(); mocks.fetchLocalApiJSONMock.mockImplementation(original); }
    });

    it.each([false, true])('accepts settings and sends after an environment refresh during bootstrap: %s', async (refreshEnvironment) => {
      const settingsGate = deferred<void>();
      mocks.state.settingsGate = settingsGate.promise;
      const { host, dispose } = await renderPage(false);
      try {
        await vi.waitFor(() => expect(mocks.fetchLocalApiJSONMock.mock.calls.some(([url]) => url === '/_redeven_proxy/api/settings')).toBe(true));
        const editorBeforeRefresh = host.querySelector('textarea');
        if (refreshEnvironment) {
          for (let revision = 1; revision <= 4; revision++) { mocks.state.setEnvironmentRevision(revision); await flush(); }
        }
        expect(host.querySelector('textarea')).toBe(editorBeforeRefresh);
        await flush();
        settingsGate.resolve();
        await vi.waitFor(() => expect(host.querySelector('.flower-settings-read-status')).toBeNull());
        const textarea = host.querySelector('textarea')!;
        textarea.value = 'Bootstrap race diagnostic';
        textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
        host.querySelector<HTMLButtonElement>('button.flower-composer-submit')!.click();
        await vi.waitFor(() => expect(mocks.notificationMock.error.mock.calls).toEqual([]));
        await vi.waitFor(() => expect(mocks.fetchLocalApiJSONMock.mock.calls.some(([url, init]) => url === '/_redeven_proxy/api/ai/turns' && init?.method === 'POST')).toBe(true));
        expect(mocks.fetchLocalApiJSONMock.mock.calls.filter(([url, init]) => url === '/_redeven_proxy/api/ai/turns' && init?.method === 'POST')).toHaveLength(1);
        expect(mocks.notificationMock.error).not.toHaveBeenCalled();
      } finally {
        settingsGate.resolve();
        dispose();
      }
    });

    it.each(['revalidating', 'denied'] as const)('blocks new sends during %s and restores the same draft and composer after confirmation', async phase => {
      const { host, dispose } = await renderPage();
      try {
        const editor = host.querySelector<HTMLTextAreaElement>('textarea')!;
        editor.value = 'Keep my current draft';
        editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
        mocks.state.setResourcePhase(phase);
        await flush();
        expect(host.querySelector('textarea')).toBe(editor);
        expect(host.querySelector<HTMLButtonElement>('.flower-composer-submit')!.disabled).toBe(true);
        editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        expect(mocks.fetchLocalApiJSONMock.mock.calls.filter(([url, init]) => url.endsWith('/turns') && init?.method === 'POST')).toHaveLength(0);
        mocks.state.setResourcePhase('ready');
        await flush();
        expect(host.querySelector('textarea')).toBe(editor);
        expect(editor.value).toBe('Keep my current draft');
        host.querySelector<HTMLButtonElement>('.flower-composer-submit')!.click();
        await vi.waitFor(() => expect(mocks.fetchLocalApiJSONMock.mock.calls.filter(([url, init]) => url.endsWith('/turns') && init?.method === 'POST')).toHaveLength(1));
      } finally { dispose(); }
    });

    it('keeps explicit inspection read-only even with writable environment permissions', async () => {
      const { host, dispose } = await renderPage(true, { readOnly: true });
      try {
        const editor = host.querySelector<HTMLTextAreaElement>('textarea')!;
        editor.value = 'Do not submit from inspection';
        editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
        expect(host.querySelector<HTMLButtonElement>('.flower-composer-submit')!.disabled).toBe(true);
        editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await flush();
        expect(mocks.fetchLocalApiJSONMock.mock.calls.filter(([url, init]) => url.endsWith('/turns') && init?.method === 'POST')).toHaveLength(0);
      } finally { dispose(); }
    });

    it.each(['completed', 'failed'])('opens a %s automation node and its files through the real guarded adapter', async state => {
      const preview = vi.fn(), directory = vi.fn();
      const errors: string[] = [];
      const recordError = (event: ErrorEvent) => errors.push(event.message);
      const node = { id: 'report', title: 'Inspect saved report', kind: 'task' as const };
      const run: Run = { id: 'saved-run', workflow_id: 'workflow', directory: '/state/automation/runs/saved-run', previous_directory: '/old/run', workspace_ready: true,
        definition_version: 1, definition: { format: 2, title: 'Report', goal: 'Inspect report', model: 'openai/gpt-5.2', working_directory: '/project', max_concurrent: 1, timeout_seconds: 600, allow_partial: false, nodes: [node] },
        status: state, revision: 1, context_revision: 1, scheduled_at: '2026-11-17T12:00:00Z', contributions: [], artifacts: [],
        attempts: [{ id: 'attempt', node_id: node.id, number: 1, state, context_revision: 1, thread_id: 'thread-1' }],
      };
      mockCurrentItems([
        { id: 'summary', turn_id: 'turn-report', kind: 'assistant', text: 'Retained report evidence.' },
        ...['/old/run/outputs/report.txt', '/project/reference.txt'].map((path, index) => ({
          id: `file-${index}`, turn_id: 'turn-report', kind: 'tool', activity: {
            item_id: `file-${index}`, tool_id: `file-${index}`, tool_name: 'file.read', kind: 'tool', status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
            presentation: { label: path.split('/').at(-1), renderer: 'file', target_refs: [{ kind: 'file', label: path.split('/').at(-1), path }], payload: { operation: 'read', display_name: path.split('/').at(-1), content: 'Evidence', line_offset: 1, line_count: 1, total_lines: 1 } },
          },
        })),
      ]);
      const { host, dispose } = await renderPage(false, {
        readOnly: true,
        presentation: 'companion',
      }, page => <AutomationRunCanvas run={run} storageKey="guarded-node-inspection" t={key => automationText('en-US', key)} busy={false} canWrite onResume={() => {}} onFiles={directory} onPreview={preview} onOpenDirectory={directory}
        renderFlower={surface => page({ fileNavigation: defaults => automationFileNavigation(() => surface.run, defaults, surface), embeddedConversation: surface.embeddedConversation, get engaged() { return surface.engaged; }, get transcriptVisible() { return surface.transcriptVisible; } })} />);
      window.addEventListener('error', recordError);
      try {
        host.querySelector<HTMLButtonElement>('button[aria-label="Inspect saved report"]')!.click();
        const inspector = await vi.waitFor(() => {
          const panel = document.querySelector<HTMLElement>('.automation-run-inspector');
          expect(panel?.textContent).toContain('Retained report evidence.');
          return panel!;
        });
        const sequence = await vi.waitFor(() => {
          const button = inspector.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle[aria-expanded="false"]');
          expect(button).not.toBeNull();
          return button!;
        });
        sequence.click();
        await vi.waitFor(() => expect(inspector.querySelector('[data-flower-activity-item-id="file-0"]')).not.toBeNull());
        for (const [index, name] of ['report.txt', 'reference.txt'].entries()) {
          inspector.querySelector<HTMLButtonElement>(`[data-flower-activity-item-id="file-${index}"] button[data-flower-disclosure-trigger]`)!.click();
          await flush();
          inspector.querySelector<HTMLButtonElement>(`button[aria-label="Preview file: ${name}"]`)!.click();
          inspector.querySelector<HTMLButtonElement>(`button[aria-label="Browse folder: ${name}"]`)!.click();
          await flush();
        }
        expect(preview).toHaveBeenCalledWith('outputs/report.txt');
        expect(directory).toHaveBeenCalledWith('outputs');
        expect(mocks.openFilePreviewMock).toHaveBeenCalledWith(expect.objectContaining({ path: '/project/reference.txt' }), expect.anything());
        expect(mocks.openFileBrowserAtPathMock).toHaveBeenCalledWith('/project', expect.anything());
        expect(inspector.querySelector('textarea')).toBeNull();
        await flush();
        expect(errors).toEqual([]);
        expect(mocks.fetchLocalApiJSONMock.mock.calls.filter(([url, init]) => url.endsWith('/turns') && init?.method === 'POST')).toHaveLength(0);
      } finally { dispose(); window.removeEventListener('error', recordError); }
    });

    it('renders the shared Flower layout with New chat, thread history, settings, and model visibility', async () => {
      const { host, dispose } = await renderPage();
      try {
        expect(host.querySelector('.flower-component-thread-rail')).toBeTruthy();
        expect(host.querySelector('button[aria-label="New chat"]')?.textContent).toContain('New chat');
        const chatHeader = host.querySelector('.flower-chat-header');
        expect(chatHeader?.querySelector('.flower-chat-header-title')?.textContent).toContain('Ask Flower');
        expect(chatHeader?.textContent).not.toContain('Ready');
        expect(host.querySelector('.flower-model-reasoning-model-label')?.textContent).toContain('OpenAI / gpt-5.2');
        expect(host.querySelector('button[aria-label="Flower settings"]')).toBeTruthy();
      } finally {
        dispose();
      }
    });

    it('admits Flower requests only while AI readiness is operational and preserves the external draft', async () => {
      mocks.state.setReadinessSnapshot({
        state: 'migrating', reason_code: '', retryable: false, safe_to_retry: false,
      });
      const { host, dispose, draftCoordinator } = await renderPage(false);
      try {
        await flush();
        expect(host.querySelector('.flower-component-thread-rail')).toBeNull();
        expect(mocks.fetchLocalApiJSONMock).not.toHaveBeenCalled();
        expect(mocks.subscribeThreadMock).not.toHaveBeenCalled();

        mocks.state.setReadinessSnapshot({
          state: 'ready', reason_code: '', retryable: false, safe_to_retry: false,
        });
        for (let attempt = 0; attempt < 20 && !host.querySelector('textarea'); attempt += 1) await flush();
        expect(host.querySelector('.flower-component-thread-rail')).not.toBeNull();
        expect(mocks.fetchLocalApiJSONMock).toHaveBeenCalled();

        const composer = host.querySelector<HTMLTextAreaElement>('textarea')!;
        composer.value = 'Keep this draft across AI maintenance.';
        composer.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await flush();
        await flush();
        expect(draftCoordinator.read('__new_thread__').value.text).toBe('Keep this draft across AI maintenance.');
        const requestsAfterReady = mocks.fetchLocalApiJSONMock.mock.calls.length;

        mocks.state.setReadinessSnapshot({
          state: 'blocked', reason_code: 'store_integrity_error', retryable: false, safe_to_retry: false,
        });
        await flush();
        expect(host.querySelector('.flower-component-thread-rail')).toBeNull();
        expect(mocks.fetchLocalApiJSONMock).toHaveBeenCalledTimes(requestsAfterReady);

        mocks.state.setReadinessSnapshot({
          state: 'ready', reason_code: '', retryable: false, safe_to_retry: false,
        });
        for (let attempt = 0; attempt < 20 && !host.querySelector('textarea'); attempt += 1) await flush();
        await flush();
        await flush();
        expect(draftCoordinator.read('__new_thread__').value.text).toBe('Keep this draft across AI maintenance.');
        expect(host.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('Keep this draft across AI maintenance.');
        expect(mocks.fetchLocalApiJSONMock.mock.calls.length).toBeGreaterThan(requestsAfterReady);
        expect(mocks.notificationMock.error).not.toHaveBeenCalled();
      } finally {
        dispose();
      }
    });

    it('stops parallel bootstrap reads when readiness is lost during settings loading', async () => {
      const settingsGate = deferred<void>();
      mocks.state.settingsGate = settingsGate.promise;
      mocks.state.setReadinessSnapshot({
        state: 'migrating', reason_code: '', retryable: false, safe_to_retry: false,
      });
      const { host, dispose } = await renderPage(false);
      try {
        mocks.state.setReadinessSnapshot({
          state: 'ready', reason_code: '', retryable: false, safe_to_retry: false,
        });
        const bootstrapURLs = [
          '/_redeven_proxy/api/settings',
          '/_redeven_proxy/api/ai/models?mode=baseline',
          '/_redeven_proxy/api/ai/threads?limit=25',
        ];
        for (let attempt = 0; attempt < 20; attempt += 1) {
          if (bootstrapURLs.every(url => mocks.fetchLocalApiJSONMock.mock.calls.some(([admittedURL]) => admittedURL === url))) break;
          await flush();
        }
        const admittedReads = mocks.fetchLocalApiJSONMock.mock.calls.map(([url]) => url);
        expect(admittedReads).toEqual(expect.arrayContaining(bootstrapURLs));

        mocks.state.setReadinessSnapshot({
          state: 'blocked', reason_code: 'store_integrity_error', retryable: false, safe_to_retry: false,
        });
        await flush();
        expect(host.querySelector('.flower-component-thread-rail')).toBeNull();

        settingsGate.resolve();
        await flush();
        await flush();
        expect(mocks.fetchLocalApiJSONMock.mock.calls.map(([url]) => url)).toEqual(admittedReads);
      } finally {
        dispose();
      }
    });

    it('loads typed thread detail when a history thread is selected', async () => {
      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(mocks.fetchLocalApiJSONMock).toHaveBeenCalledWith('/_redeven_proxy/api/ai/threads/thread-1/history', expect.objectContaining({ method: 'POST', body: JSON.stringify({ reading_tail: true }), signal: expect.any(AbortSignal), sessionBound: true }));
        expect(mocks.currentItemsMock).toHaveBeenCalledWith({ threadId: 'thread-1' });
        expect(host.textContent).toContain('Transcript for thread-1');
      } finally {
        dispose();
      }
    });

    it.each(['terminal','appearance'] as const)('imports one requested %s theme from a completed Flower thread into the originating client', async kind => {
      const id = 'f6ad6eab-32b1-4253-ab46-ed547d4bfa5e', thread = 'thread-1';
      const name = `scratch/${themeImportFilename(id, kind)}`, path = `/tasks/${thread}/${name}`;
      const palette = {...(kind === 'terminal' ? terminalPresetDocument(TERMINAL_THEME_DEFINITIONS[0]) : exportRedevenPreset(redevenShellPresets.find(item => item.name === 'mist')!)), name:'Nocturne'};
      const content = JSON.stringify(palette);
      const original = mocks.fetchLocalApiJSONMock.getMockImplementation()!;
      mocks.fetchLocalApiJSONMock.mockImplementation(async (url, init) => {
        if (url.endsWith(`/${thread}/task-files`)) return {working:[{name,path,size:content.length}],working_path:`/tasks/${thread}`};
        if (url.includes(`/${thread}/task-file-content?`)) {
          const args = new URL(url,'http://localhost').searchParams;
          expect(args.get('kind')).toBe('working'); expect(args.get('path')).toBe(path);
          const bytes = new TextEncoder().encode(content);
          return {size:bytes.length,bytes:btoa(String.fromCharCode(...bytes)),version:'1',next_offset:bytes.length};
        }
        const result = await original(url,init);
        if (url.endsWith(`/${thread}/history`) || url.endsWith(`/${thread}`)) Object.assign(result.current as object, {turns:[{
          turn_id:`turn-${thread}`,run_id:`run-${thread}`,started_at:'1970-01-01T00:00:09Z',ended_at:'1970-01-01T00:00:10Z',outcome:'completed',elapsed_ms:1000,work_duration_ms:1000,waiting_ms:0,final_item_ids:[`assistant-${thread}`],final_boundary_complete:true,
        }]});
        return result;
      });
      const namespace = 'flower-theme-handoff';
      const profile = await personalUIFixture(namespace);
      function Authorize() { onCleanup(profile.dispose); expectThemeImport('env-1',thread,id,kind,useThemeDocumentInstaller()); return null; }
      const { host, dispose } = await renderPage(true, {}, page => <FloeProvider config={{storage:{namespace}, theme:{defaultTheme:'light', shellPresets:redevenShellPresets, additionalShellPresets:themeStudioPresets}}}><Authorize />{page({})}</FloeProvider>);
      try {
        await selectHistoryThread(host);
        const prefs = useTerminalPreferences();
        await vi.waitFor(() => expect(mocks.notificationMock.success).toHaveBeenCalledOnce());
        if (kind === 'terminal') {
          expect(prefs.customTheme(prefs.userTheme())).toEqual(palette);
          expect(prefs.customThemes().filter(entry => entry.document.name === palette.name)).toHaveLength(1);
        } else {
          const entries = personalValue('shell').library;
          expect(entries).toHaveLength(1); expect(entries[0].document).toEqual(palette);
        }
      } finally {
        dispose();
        mocks.fetchLocalApiJSONMock.mockImplementation(original);
        const storage = resolveUIStorage();
        for (const key of storage.keys()) {
          if (key.startsWith(namespace)) storage.removeItem(key);
        }
      }
    });

    it('shows live streaming output when transcript persistence has not caught up', async () => {
      mocks.state.currentItems = [
        {
          id: 'thinking:turn-thread-1:1', turn_id: 'turn-thread-1', run_id: 'run-fixture', ordinal: 1,
          kind: 'thinking', text: 'Inspecting the workspace', live: true,
        },
        {
          id: 'assistant:turn-thread-1:1', turn_id: 'turn-thread-1', run_id: 'run-fixture', ordinal: 2,
          kind: 'assistant', text: 'Live answer recovered from the typed current view.', live: true,
        },
      ];

      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain('Live answer recovered from the typed current view.');
        expect(host.textContent).not.toContain('Unable to recover');
      } finally {
        dispose();
      }
    });

    it('maps Env-local message blocks into the shared Flower inline transcript', async () => {
      mockCurrentItems([
        { id: 'assistant-inline-before', turn_id: 'turn-inline', kind: 'assistant', text: 'I will inspect the Env workspace.', created_at: '1970-01-01T00:00:10Z' },
        {
          id: 'tool-read', turn_id: 'turn-inline', kind: 'tool',
          activity: {
            item_id: 'tool-read', tool_id: 'tool-read', tool_name: 'terminal_exec', kind: 'tool',
            status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
            started_at_unix_ms: 10, ended_at_unix_ms: 1260,
            presentation: { label: 'pwd', renderer: 'terminal', payload: { command: 'pwd', exit_code: 0 } },
          },
        },
        { id: 'assistant-inline-after', turn_id: 'turn-inline', kind: 'assistant', text: 'Env workspace inspection is complete.', created_at: '1970-01-01T00:00:11Z' },
        {
          id: 'tool-search', turn_id: 'turn-search', kind: 'tool',
          activity: {
            item_id: 'tool-search', tool_id: 'tool-search', tool_name: 'web_search_pages', kind: 'hosted_tool',
            status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
            presentation: { label: 'Flower inline transcript', renderer: 'web_search', payload: { query: 'Flower inline transcript', sources: [] } },
          },
        },
      ]);
      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        const transcriptText = host.textContent ?? '';
        expect(transcriptText.indexOf('I will inspect the Env workspace.')).toBeLessThan(transcriptText.indexOf('Run command'));
        expect(transcriptText.indexOf('Run command')).toBeLessThan(transcriptText.indexOf('Env workspace inspection is complete.'));
        expect(host.querySelectorAll('.flower-activity-inline-row')).toHaveLength(2);
        const terminalButton = host.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="tool-read"] button.flower-activity-inline-button');
        expect(terminalButton).toBeTruthy();
        terminalButton?.click();
        await flush();
        expect(host.textContent).toContain('pwd');
        expect(host.textContent).toContain('Flower inline transcript');
      } finally {
        dispose();
      }
    });

    it('accepts persisted todo activity payload metadata from runtime transcripts', async () => {
      mockCurrentItems([{
        id: 'tool-todos', turn_id: 'turn-todos', kind: 'tool',
        activity: {
          item_id: 'tool-todos', tool_id: 'tool-todos', tool_name: 'write_todos', kind: 'tool',
          status: 'success', severity: 'normal', needs_attention: false, requires_approval: false,
          presentation: {
            label: 'Update todos', renderer: 'todos',
            payload: {
              operation: 'write',
              items: [{ text: 'Review AI Agent progress', status: 'completed' }],
            },
          },
        },
      }, {
        id: 'assistant-todos', turn_id: 'turn-todos', kind: 'assistant', text: 'Todo-backed answer is visible.',
      }]);

      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).not.toContain('Flower contract error');
        expect(host.textContent).toContain('Update todos');
        expect(host.textContent).toContain('Todo-backed answer is visible.');
      } finally {
        dispose();
      }
    });

    it('rejects malformed Env-local activity target line fields', async () => {
      mockCurrentItems([{
        id: 'tool-invalid', turn_id: 'turn-invalid', kind: 'tool',
        activity: {
          item_id: 'tool-invalid', tool_id: 'tool-invalid', tool_name: 'terminal_exec', kind: 'tool',
          status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: {
            label: 'pwd', renderer: 'terminal',
            target_refs: [{ kind: 'file', label: 'app.ts', line: '12' }],
            payload: { command: 'pwd' },
          },
        },
      }]);
      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain('Flower contract error: activity_item.presentation.target_refs[0].line must be a non-negative integer.');
      } finally {
        dispose();
      }
    });

    it.each([
      ['file_path', { file_path: '/workspace/env-flower/src/app.ts' }],
      ['preview_path', { preview_path: '/workspace/env-flower/src/app.ts' }],
      ['root_dir', { root_dir: '/workspace/env-flower' }],
    ])('rejects Env-local activity target ref %s fields that belong to host-only data', async (field, extra) => {
      mockCurrentItems([{
        id: 'tool-invalid-target-ref', turn_id: `turn-invalid-target-ref-${field}`, kind: 'tool',
        activity: {
          item_id: 'tool-invalid-target-ref', tool_id: 'tool-invalid-target-ref', tool_name: 'terminal_exec', kind: 'tool',
          status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: {
            label: 'pwd', renderer: 'terminal',
            target_refs: [{ kind: 'file', label: 'app.ts', ...extra }],
            payload: { command: 'pwd' },
          },
        },
      }]);
      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain(`Flower contract error: activity_item.presentation.target_refs[0].${field} is not part of the activity target ref contract.`);
      } finally {
        dispose();
      }
    });

    it.each([
      ['path', { path: '/workspace/env-flower/src/app.ts' }],
      ['cwd', { cwd: '/workspace/env-flower' }],
      ['rootDir', { rootDir: '/workspace/skills/frontend-design' }],
    ])('rejects nested Env-local activity payload %s fields that belong to host-only data', async (field, result) => {
      mockCurrentItems([{
        id: 'tool-invalid-nested', turn_id: `turn-invalid-nested-${field}`, kind: 'tool',
        activity: {
          item_id: 'tool-invalid-nested', tool_id: 'tool-invalid-nested', tool_name: 'retired_tool', kind: 'tool',
          status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: { label: 'Done', renderer: 'structured', payload: { result } },
        },
      }]);
      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain(`Flower contract error: activity_item.presentation.payload.result.${field} is not part of the nested activity payload contract.`);
      } finally {
        dispose();
      }
    });

    it('opens Env file browser and preview from Flower file activity details', async () => {
      mockCurrentItems([{
        id: 'msg-file-read', turn_id: 'turn-file-read', kind: 'tool',
        activity: {
          item_id: 'tool-file-read', tool_id: 'tool-file-read', tool_name: 'file.read', kind: 'tool',
          status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: {
            label: 'app.ts', renderer: 'file',
            target_refs: [{ kind: 'file', label: 'app.ts', path: '/workspace/src/app.ts' }],
            payload: {
              operation: 'read', display_name: 'app.ts',
              content: 'export const app = true;\n', line_offset: 1, line_count: 1, total_lines: 1,
            },
          },
        },
      }]);

      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain('Read');
        expect(host.textContent).toContain('app.ts');
        expect(host.textContent).not.toContain('#dcbdf9b8c27f');
        (host.querySelector('[data-flower-activity-item-id="msg-file-read"] .flower-activity-inline-button') as HTMLButtonElement).click();
        await flush();
        const browse = host.querySelector('button[aria-label="Browse folder: app.ts"]') as HTMLButtonElement | null;
        const preview = host.querySelector('button[aria-label="Preview file: app.ts"]') as HTMLButtonElement | null;
        expect(browse).toBeTruthy();
        expect(preview).toBeTruthy();
        browse?.click();
        preview?.click();
        await flush();
        expect(mocks.openFileBrowserAtPathMock).toHaveBeenCalledWith('/workspace/src', expect.objectContaining({openStrategy:'focus_latest_or_create'}));
        expect(mocks.openFilePreviewMock).toHaveBeenCalledWith(expect.objectContaining({path:'/workspace/src/app.ts'}), expect.objectContaining({reusePolicy:'same_file_or_create'}));
      } finally {
        dispose();
      }
    });

    it('renders sanitized skill_use activity payloads', async () => {
      mockCurrentItems([{
        id: 'msg-use-skill', turn_id: 'turn-use-skill', kind: 'tool',
        activity: {
          item_id: 'tool-use-skill', tool_id: 'tool-use-skill', tool_name: 'skill_use', kind: 'tool',
          status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: {
            label: 'frontend-design', renderer: 'structured',
            payload: {
              operation: 'skill_use', name: 'frontend-design', content: 'Loaded frontend design guidance.',
              content_ref: 'content_123', activation_id: 'act_123',
            },
          },
        },
      }]);

      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain('frontend-design');
        const disclosure = host.querySelector<HTMLButtonElement>('[data-flower-activity-item-id="msg-use-skill"] button.flower-activity-inline-button')!;
        expect(disclosure.getAttribute('aria-expanded')).toBe('false');
        disclosure.click();
        await flush();
        expect(disclosure.getAttribute('aria-expanded')).toBe('true');
        expect(host.textContent).not.toContain('Loaded frontend design guidance.');
      } finally {
        dispose();
      }
    });

    it('opens Env file browser and preview from relative file_apply_patch diff details', async () => {
      mockCurrentItems([{
        id: 'msg-patch', turn_id: 'turn-patch', kind: 'tool',
        activity: {
          item_id: 'tool-patch', tool_id: 'tool-patch', tool_name: 'file_apply_patch', kind: 'tool',
          status: 'success', severity: 'quiet', needs_attention: false, requires_approval: false,
          presentation: {
            label: 'file_apply_patch', renderer: 'patch',
            target_refs: [{ kind: 'file', label: 'src/app.ts', path: '/workspace/src/app.ts' }],
            payload: {
              operation: 'file_apply_patch',
              mutations: [{
                display_name: 'src/app.ts', target: {kind:'file',label:'app.ts',path:'/workspace/src/app.ts'}, change_type: 'update', additions: 1, deletions: 1,
                unified_diff: [
                  '--- a/src/app.ts', '+++ b/src/app.ts', '@@ -1,2 +1,2 @@',
                  '-export const oldValue = 1;', '+export const newValue = 2;', ' shared();',
                ].join('\n'),
              }],
            },
          },
        },
      }]);

      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain('Edit');
        expect(host.textContent).toContain('src/app.ts');
        (host.querySelector('[data-flower-activity-item-id="msg-patch"] .flower-activity-inline-button') as HTMLButtonElement).click();
        await flush();
        const browse = host.querySelector('button[aria-label="Browse folder: src/app.ts"]') as HTMLButtonElement | null;
        const preview = host.querySelector('button[aria-label="Preview file: src/app.ts"]') as HTMLButtonElement | null;
        expect(browse).toBeTruthy();
        expect(preview).toBeTruthy();
        browse?.click();
        preview?.click();
        await flush();
        expect(mocks.openFileBrowserAtPathMock).toHaveBeenCalledWith('/workspace/src', expect.objectContaining({openStrategy:'focus_latest_or_create'}));
        expect(mocks.openFilePreviewMock).toHaveBeenCalledWith(expect.objectContaining({path:'/workspace/src/app.ts'}), expect.objectContaining({reusePolicy:'same_file_or_create'}));
      } finally {
        dispose();
      }
    });

    it('uses Env-local i18n copy for the shared thread context menu', async () => {
      const { host, dispose } = await renderPage();
      try {
        const menuButton = host.querySelector(
          '.flower-thread-card-menu-button',
        ) as HTMLButtonElement | null;
        expect(menuButton).toBeTruthy();
        menuButton?.click();
        await Promise.resolve();
        await Promise.resolve();
        expect(document.body.textContent).toContain('Mock copy thread ID');
        expect(document.body.textContent).toContain('Mock copy working directory');
        expect(document.body.textContent).toContain('Mock fork');
        expect(document.body.textContent).toContain('Mock pin conversation');
        expect(document.body.textContent).toContain('Mock rename');
        expect(document.body.textContent).not.toContain('Copy ID');
        expect(document.body.textContent).not.toContain('Copy work directory');
      } finally {
        dispose();
      }
    });

    it('shows a contract error instead of dropping malformed typed input interactions', async () => {
      mocks.state.currentInteractions = [{
        id: '',
        turn_id: 'turn-thread-1',
        run_id: 'run-fixture',
        kind: 'input',
        input: {
          summary: 'Need input',
          questions: [{ id: 'next_step', prompt: 'Choose the next step.', kind: 'select', options: ['Continue'] }],
        },
      }];
      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain('Flower contract error: current interaction requires exact id, turn_id, and run_id.');
        expect(host.querySelector('[data-flower-input-request-prompt]')).toBeNull();
      } finally {
        dispose();
      }
    });

    it('requires read_status.read_state from the Env-local local API contract', async () => {
      mocks.state.omitReadState = true;
      const { host, dispose } = await renderPage();
      try {
        await selectHistoryThread(host);
        expect(host.textContent).toContain('Flower contract error: thread.read_status.read_state is required.');
      } finally {
        dispose();
      }
    });

    it('starts a new Env-local Flower chat through one create-and-admit turn request', async () => {
      const { host, dispose } = await renderPage();
      try {
        const textarea = host.querySelector('textarea') as HTMLTextAreaElement;
        textarea.value = '你好，Flower';
        textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await flush();
        const sendButton = host.querySelector('button.flower-composer-submit[aria-label="Send"]') as HTMLButtonElement | null;
        expect(sendButton).toBeTruthy();
        expect(sendButton?.disabled).toBe(false);
        sendButton?.click();
        let turnRequest: (typeof mocks.fetchLocalApiJSONMock.mock.calls)[number] | undefined;
        for (let attempt = 0; attempt < 20 && !turnRequest; attempt += 1) {
          await flush();
          turnRequest = mocks.fetchLocalApiJSONMock.mock.calls.find(([url, init]) => (
            String(url).endsWith('/_redeven_proxy/api/ai/turns') && init?.method === 'POST'
          ));
        }
        expect(turnRequest).toBeTruthy();
        expect(mocks.subscribeThreadMock).not.toHaveBeenCalled();
        const turnBody = JSON.parse(String(turnRequest?.[1]?.body ?? '{}')) as {
          input: Record<string, unknown>;
        };
        expect(turnBody).toEqual(expect.objectContaining({
          storage_generation: 'b'.repeat(32),
          model: 'openai/gpt-5.2',
          input: expect.objectContaining({ text: '你好，Flower', attachments: [] }),
          create: expect.objectContaining({
            client_request_id: expect.stringMatching(/^client_/u),
            model_id: 'openai/gpt-5.2',
            working_dir: '',
          }),
        }));
        expect(turnBody).not.toHaveProperty('thread_id');
        expect(turnBody.input).not.toHaveProperty('attachment_ids');
      } finally {
        dispose();
      }
    });

    it('does not send while IME composition owns Enter', async () => {
      const { host, dispose } = await renderPage();
      try {
        const textarea = host.querySelector('textarea') as HTMLTextAreaElement;
        textarea.value = '中文输入';
        textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
        textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }));
        await flush();
        expect(mocks.fetchLocalApiJSONMock.mock.calls.filter(([url, init]) => String(url).endsWith('/turns') && init?.method === 'POST')).toHaveLength(0);
        textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        await flush();
        await flush();
        expect(mocks.fetchLocalApiJSONMock.mock.calls.filter(([url, init]) => String(url).endsWith('/turns') && init?.method === 'POST')).toHaveLength(1);
      } finally {
        dispose();
      }
    });
  });
}
