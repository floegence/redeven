// @vitest-environment jsdom

import { render } from 'solid-js/web';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RuntimeMonitorPanel } from './RuntimeMonitorPanel';

type deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function createDeferred<T>(): deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const rpcMocks = vi.hoisted(() => ({
  monitor: {
    getSysMonitor: vi.fn(),
    killProcess: vi.fn(),
  },
  sessions: {
    listActiveSessions: vi.fn(),
  },
}));

const notificationMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

const clipboardMocks = vi.hoisted(() => ({
  writeText: vi.fn(),
}));

const envContextMocks = vi.hoisted(() => ({
  openFlowerTurnLauncher: vi.fn(),
  permissions: { can_read: true, can_execute: true },
}));

vi.mock('@floegence/floe-webapp-core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core')>(),
  cn: (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(' '),
  useNotification: () => notificationMocks,
}));

vi.mock('@floegence/floe-webapp-core/loading', () => ({
  LoadingOverlay: (props: any) => (props.visible ? <div>{props.message}</div> : null),
}));

vi.mock('@floegence/floe-webapp-core/layout', () => ({
  AppViewport: (props: any) => <>{props.children}</>,
  Panel: (props: any) => <div>{props.children}</div>,
  PanelContent: (props: any) => <div>{props.children}</div>,
}));

vi.mock('@floegence/floe-webapp-core/ui', async importOriginal => ({
  ...await importOriginal<typeof import('@floegence/floe-webapp-core/ui')>(),
  createFloatingPresence: (options: { open: () => boolean }) => ({
    mounted: () => Boolean(options.open()),
    exiting: () => false,
    state: () => (options.open() ? 'entered' : 'exited'),
  }),
  MonitoringChart: (props: any) => (
    <div
      data-testid={props.showLegend ? 'network-chart' : 'cpu-chart'}
      data-samples={props.series[0].data.join(',')}
      data-series-colors={props.series.map((series: { color?: string }) => series.color ?? '').join(',')}
    >{props.title}{props.headerMeta}</div>
  ),
  SurfaceFloatingLayer: (props: any) => {
    const { children, layerRef, position, class: className, style, ...rest } = props;
    return (
      <div
        ref={layerRef}
        class={className}
        style={{
          ...(style ?? {}),
          left: `${position?.x ?? 0}px`,
          top: `${position?.y ?? 0}px`,
        }}
        data-floe-local-interaction-surface="true"
        {...rest}
      >
        {children}
      </div>
    );
  },
}));

vi.mock('@floegence/floe-webapp-protocol', () => ({
  useProtocol: () => ({
    session: () => ({ id: 'protocol-client' }),
    status: () => 'connected',
  }),
}));

vi.mock('../protocol/redeven_v1', () => ({
  useRedevenRpc: () => rpcMocks,
}));

vi.mock('../pages/EnvContext', () => {
  const envAccessor = Object.assign(
    () => ({ permissions: envContextMocks.permissions }),
    { state: 'ready' },
  );

  return {
    useEnvContext: () => ({
      env: envAccessor,
      openFlowerTurnLauncher: envContextMocks.openFlowerTurnLauncher,
    }),
  };
});

vi.mock('../utils/permission', () => ({
  isPermissionDeniedError: () => false,
}));

vi.mock('./PermissionEmptyState', () => ({
  PermissionEmptyState: () => <div>Permission denied</div>,
}));

async function flushPanel() {
  await Promise.resolve();
  await Promise.resolve();
}

function makeSnapshot(timestampMs: number, processes: Array<Record<string, unknown>> = []) {
  return {
    cpuUsage: 12.5,
    cpuCores: 8,
    loadAverage: [1, 0.5, 0.25],
    memoryTotalBytes: 16 * 1024 * 1024 * 1024,
    memoryUsedBytes: 8 * 1024 * 1024 * 1024,
    networkBytesReceived: 100,
    networkBytesSent: 200,
    networkSpeedReceived: 10,
    networkSpeedSent: 20,
    platform: 'darwin',
    processes,
    timestampMs,
  };
}

describe('RuntimeMonitorPanel', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    rpcMocks.monitor.getSysMonitor.mockReset();
    rpcMocks.monitor.killProcess.mockReset();
    rpcMocks.sessions.listActiveSessions.mockReset();
    rpcMocks.sessions.listActiveSessions.mockResolvedValue({ sessions: [] });
    rpcMocks.monitor.killProcess.mockResolvedValue({ ok: true, pid: 4242 });
    notificationMocks.success.mockReset();
    notificationMocks.error.mockReset();
    clipboardMocks.writeText.mockReset();
    clipboardMocks.writeText.mockResolvedValue(undefined);
    envContextMocks.openFlowerTurnLauncher.mockReset();
    envContextMocks.permissions = { can_read: true, can_execute: true };

    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: clipboardMocks.writeText,
      },
    });

    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.useRealTimers();
  });

  it('uses one initial loading surface and retains charts while refreshing', async () => {
    const initial = createDeferred<ReturnType<typeof makeSnapshot>>();
    const refresh = createDeferred<ReturnType<typeof makeSnapshot>>();
    rpcMocks.monitor.getSysMonitor.mockReturnValueOnce(initial.promise).mockReturnValue(refresh.promise);
    const dispose = render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    try {
      await flushPanel();
      expect(host.querySelector('[role="status"]')).not.toBeNull();
      expect(host.querySelector('.redeven-loading-curtain')).toBeNull();
      expect(host.querySelector('[data-testid="cpu-chart"]')).toBeNull();
      initial.resolve(makeSnapshot(1));
      await flushPanel();
      const chart = host.querySelector('[data-testid="cpu-chart"]');
      expect(chart).not.toBeNull();
      expect(chart?.textContent).toContain('12.5%');
      expect(chart?.textContent).toContain('8 cores');
      await vi.advanceTimersByTimeAsync(2000);
      expect(host.querySelector('[data-testid="cpu-chart"]')).toBe(chart);
      expect(host.querySelector('[role="status"]')?.textContent ?? '').toBe('');
      refresh.resolve(makeSnapshot(2));
      await flushPanel();
      expect(host.querySelector('[data-testid="cpu-chart"]')).toBe(chart);
    } finally { dispose(); }
  });

  it.each(['page', 'workbench'] as const)('keeps a zero-traffic %s chart mounted across polling', async (variant) => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue({
      ...makeSnapshot(1),
      networkBytesReceived: 0,
      networkBytesSent: 0,
      networkSpeedReceived: 0,
      networkSpeedSent: 0,
    });
    const dispose = render(() => <RuntimeMonitorPanel variant={variant} />, host);
    try {
      await flushPanel();
      const chart = host.querySelector('[data-testid="network-chart"]');
      expect(chart?.textContent).toContain('In: 0 B/s | Out: 0 B/s');
      rpcMocks.monitor.getSysMonitor.mockResolvedValue({
        ...makeSnapshot(2001),
        networkSpeedReceived: 1024,
        networkSpeedSent: 2048,
      });
      await vi.advanceTimersByTimeAsync(2000);
      expect(host.querySelector('[data-testid="network-chart"]')).toBe(chart);
      expect(chart?.textContent).toContain('In: 1 kB/s | Out: 2 kB/s');
    } finally { dispose(); }
  });

  it.each(['page', 'workbench'] as const)('recovers the %s network chart after an initial request failure and retry', async (variant) => {
    const retry = createDeferred<ReturnType<typeof makeSnapshot>>();
    rpcMocks.monitor.getSysMonitor.mockRejectedValueOnce(new Error('Monitoring unavailable')).mockReturnValueOnce(retry.promise);
    const dispose = render(() => <RuntimeMonitorPanel variant={variant} />, host);
    try {
      await flushPanel();
      expect(host.querySelector('[role="alert"]')?.textContent).toBe('Monitoring unavailable');
      const retryButton = Array.from(host.querySelectorAll('button')).find(button => button.textContent?.includes('Retry'));
      expect(retryButton).toBeDefined();
      retryButton!.click();
      await flushPanel();
      expect(rpcMocks.monitor.getSysMonitor).toHaveBeenCalledTimes(2);
      retry.resolve({ ...makeSnapshot(2001), networkSpeedReceived: 0, networkSpeedSent: 0 });
      await flushPanel();
      expect(host.textContent).not.toContain('Monitoring unavailable');
      const chart = host.querySelector('[data-testid="network-chart"]');
      expect(chart?.textContent).toContain('In: 0 B/s | Out: 0 B/s');
      rpcMocks.monitor.getSysMonitor.mockResolvedValue(makeSnapshot(4001));
      await vi.advanceTimersByTimeAsync(2000);
      expect(host.querySelector('[data-testid="network-chart"]')).toBe(chart);
      expect(chart?.textContent).toContain('In: 10 B/s | Out: 20 B/s');
    } finally { dispose(); }
    const calls = rpcMocks.monitor.getSysMonitor.mock.calls.length;
    await vi.advanceTimersByTimeAsync(4000);
    expect(rpcMocks.monitor.getSysMonitor).toHaveBeenCalledTimes(calls);
  });

  it('scopes runtime monitor styles on the panel root', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(makeSnapshot(1));

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    expect(host.firstElementChild?.className).toContain('runtime-monitor-panel');
  });

  it('retains samples and current Flower readings while the offscreen panel stops rendering', async () => {
    let visibility!: (visible: boolean) => void;
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) {
        visibility = isIntersecting => callback([{ isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      observe() {}
      disconnect = disconnect;
    });
    let readPage = (): Readonly<Record<string, unknown>> | undefined => undefined;
    const reading = (timestamp: number) => ({ ...makeSnapshot(timestamp, [{pid: 42, name: `process-${timestamp}`}]), cpuUsage: timestamp });
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(reading(1));
    const dispose = render(() => <RuntimeMonitorPanel variant="workbench" registerPageContext={read => { readPage = read; }} />, host);
    try {
      visibility(true);
      await flushPanel();
      expect(host.textContent).toContain('process-1');
      visibility(false);
      rpcMocks.monitor.getSysMonitor.mockResolvedValue(reading(2));
      await vi.advanceTimersByTimeAsync(2000);
      expect(host.textContent).toContain('process-1');
      expect(host.querySelector('[data-testid="cpu-chart"]')).toBeNull();
      expect(readPage()).toMatchObject({readings: {sampled_at_ms: 2}});
      visibility(true);
      expect(host.textContent).toContain('process-2');
      expect(host.querySelector('[data-testid="cpu-chart"]')?.getAttribute('data-samples')).toBe('1,2');
    } finally {
      dispose();
      vi.unstubAllGlobals();
    }
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('loads monitoring with read permission and keeps process termination execute-gated', async () => {
    let readPage = (): Readonly<Record<string, unknown>> | undefined => undefined;
    envContextMocks.permissions = { can_read: true, can_execute: false };
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(
      makeSnapshot(1, [
        { pid: 4242, name: 'node', cpuPercent: 42, memoryBytes: 268_435_456, username: 'alice' },
      ]),
    );

    render(() => <RuntimeMonitorPanel variant="page" registerPageContext={read => { readPage = read; }} />, host);
    await flushPanel();

    expect(rpcMocks.monitor.getSysMonitor).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('node');
    expect(readPage()).toMatchObject({ sort: 'cpu', show_internal_sessions: false,
      readings: { cpu_percent: 12.5, cpu_cores: 8, sampled_at_ms: 1 } });
    expect(readPage()).not.toHaveProperty('processes');
    const callsBeforeCapture = rpcMocks.monitor.getSysMonitor.mock.calls.length;
    readPage();
    expect(rpcMocks.monitor.getSysMonitor).toHaveBeenCalledTimes(callsBeforeCapture);

    const processRow = host.querySelector('tr[data-monitor-process-selected]') as HTMLTableRowElement | null;
    processRow?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 56,
    }));
    await flushPanel();

    const killButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Kill'));
    expect(killButton?.disabled).toBe(true);
    expect(killButton?.title).toBe('Execute permission is required to terminate a process.');
    expect(rpcMocks.monitor.killProcess).not.toHaveBeenCalled();
  });

  it('does not request monitoring without read permission', async () => {
    envContextMocks.permissions = { can_read: false, can_execute: true };
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(makeSnapshot(1));

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    expect(host.textContent).toContain('Permission denied');
    expect(rpcMocks.monitor.getSysMonitor).not.toHaveBeenCalled();
    expect(rpcMocks.sessions.listActiveSessions).not.toHaveBeenCalled();
  });

  it('uses distinct semantic line colors for CPU, download, and upload', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(makeSnapshot(1));

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    expect(host.querySelector('[data-testid="cpu-chart"]')?.getAttribute('data-series-colors'))
      .toBe('var(--redeven-runtime-monitor-cpu-line)');
    expect(host.querySelector('[data-testid="network-chart"]')?.getAttribute('data-series-colors'))
      .toBe('var(--redeven-runtime-monitor-download-line),var(--redeven-runtime-monitor-upload-line)');
  });

  it('prevents overlapping polling requests while coalescing a trailing refresh', async () => {
    const first = createDeferred<ReturnType<typeof makeSnapshot>>();

    rpcMocks.monitor.getSysMonitor
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(makeSnapshot(2));

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    expect(rpcMocks.monitor.getSysMonitor).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2000);
    await flushPanel();
    await vi.advanceTimersByTimeAsync(2000);
    await flushPanel();

    expect(rpcMocks.monitor.getSysMonitor).toHaveBeenCalledTimes(1);

    first.resolve(makeSnapshot(1));
    await flushPanel();
    await flushPanel();

    expect(rpcMocks.monitor.getSysMonitor).toHaveBeenCalledTimes(2);
  });

  it('renders sessions without exposing transport internals', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(makeSnapshot(1));
    rpcMocks.sessions.listActiveSessions.mockResolvedValue({
      sessions: [{
        channelId: 'ch-direct',
        userPublicID: 'user_1',
        userEmail: 'user@example.com',
        floeApp: 'com.floegence.redeven.agent',
        codeSpaceID: '',
        sessionKind: 'local_access_resume',
        createdAtUnixMs: 1,
        connectedAtUnixMs: 2,
        canRead: true,
        canWrite: true,
        canExecute: true,
      }],
    });

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    expect(host.textContent).not.toContain('Transport');
    expect(host.textContent).not.toContain('tunnel');
  });

  it('hides current env app RPC and legacy proxy sessions by default', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(makeSnapshot(1));
    rpcMocks.sessions.listActiveSessions.mockResolvedValue({
      sessions: [
        {
          channelId: 'ch-env-rpc',
          userPublicID: 'user_env',
          userEmail: 'env@example.com',
          floeApp: 'com.floegence.redeven.agent',
          codeSpaceID: 'env-ui',
          sessionKind: 'envapp_rpc',
          createdAtUnixMs: 1,
          connectedAtUnixMs: 3,
          canRead: true,
          canWrite: false,
          canExecute: true,
        },
        {
          channelId: 'ch-env-proxy',
          userPublicID: 'user_env',
          userEmail: 'env@example.com',
          floeApp: 'com.floegence.redeven.agent',
          codeSpaceID: 'env-ui',
          sessionKind: 'envapp_proxy',
          createdAtUnixMs: 1,
          connectedAtUnixMs: 2,
          canRead: true,
          canWrite: false,
          canExecute: true,
        },
        {
          channelId: 'ch-code',
          userPublicID: 'user_code',
          userEmail: 'code@example.com',
          floeApp: 'com.floegence.redeven.code',
          codeSpaceID: 'code-1',
          sessionKind: 'codeapp',
          createdAtUnixMs: 1,
          connectedAtUnixMs: 1,
          canRead: true,
          canWrite: true,
          canExecute: true,
        },
        {
          channelId: 'ch-custom',
          userPublicID: 'user_custom',
          userEmail: 'custom@example.com',
          floeApp: 'com.example.custom',
          codeSpaceID: 'custom-target',
          sessionKind: 'custom_rpc',
          createdAtUnixMs: 1,
          connectedAtUnixMs: 4,
          canRead: true,
          canWrite: false,
          canExecute: false,
        },
      ],
    });

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    expect(host.textContent).toContain('Show internal (2)');
    expect(host.textContent).toContain('ch-code');
    expect(host.textContent).toContain('ch-custom');
    expect(host.textContent).toContain('com.example.custom');
    expect(host.textContent).not.toContain('ch-env-rpc');
    expect(host.textContent).not.toContain('ch-env-proxy');

    const showInternalButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Show internal')
    );
    expect(showInternalButton).toBeTruthy();
    showInternalButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPanel();

    expect(host.textContent).toContain('ch-env-rpc');
    expect(host.textContent).toContain('ch-env-proxy');
  });

  it('kills a process from the row context menu and refreshes monitoring', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(
      makeSnapshot(1, [
        { pid: 4242, name: 'node', cpuPercent: 87.3, memoryBytes: 268_435_456, username: 'alice' },
      ]),
    );

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    const processRow = host.querySelector('tbody tr') as HTMLTableRowElement | null;
    expect(processRow).toBeTruthy();

    processRow?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 56,
    }));
    await flushPanel();

    const killButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Kill'));
    expect(killButton).toBeTruthy();

    killButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPanel();
    await flushPanel();

    expect(rpcMocks.monitor.killProcess).toHaveBeenCalledWith({ pid: 4242 });
    expect(notificationMocks.success).toHaveBeenCalledWith('Process killed', 'node (PID 4242) was killed.');
    expect(rpcMocks.monitor.getSysMonitor).toHaveBeenCalledTimes(2);
  });

  it('keeps the workbench process context menu inside the local surface host', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(
      makeSnapshot(1, [
        { pid: 4242, name: 'node', cpuPercent: 87.3, memoryBytes: 268_435_456, username: 'alice' },
      ]),
    );

    render(() => (
      <div data-floe-dialog-surface-host="true">
        <RuntimeMonitorPanel variant="workbench" />
      </div>
    ), host);
    await flushPanel();

    const surfaceHost = host.querySelector('[data-floe-dialog-surface-host="true"]') as HTMLDivElement | null;
    const processRow = host.querySelector('tbody tr') as HTMLTableRowElement | null;
    expect(surfaceHost).toBeTruthy();
    expect(processRow).toBeTruthy();

    processRow?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 56,
    }));
    await flushPanel();

    const menu = surfaceHost?.querySelector('[role="menu"]') as HTMLDivElement | null;
    const askFlowerButton = Array.from(menu?.querySelectorAll('button') ?? []).find((button) =>
      button.textContent?.includes('Ask Flower')
    ) as HTMLButtonElement | undefined;
    expect(menu).toBeTruthy();
    expect(menu?.getAttribute('data-floe-local-interaction-surface')).toBe('true');
    expect(askFlowerButton).toBeTruthy();
  });

  it('shows a persistent selected state when a process row is clicked', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(
      makeSnapshot(1, [
        { pid: 1001, name: 'node', cpuPercent: 20.1, memoryBytes: 134_217_728, username: 'alice' },
        { pid: 1002, name: 'vite', cpuPercent: 15.4, memoryBytes: 67_108_864, username: 'bob' },
      ]),
    );

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    const processRows = Array.from(
      host.querySelectorAll('tr[data-monitor-process-selected]'),
    ) as HTMLTableRowElement[];
    expect(processRows).toHaveLength(2);

    processRows[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPanel();

    let selectedRows = Array.from(
      host.querySelectorAll('tr[data-monitor-process-selected]'),
    ) as HTMLTableRowElement[];

    expect(selectedRows[0]?.getAttribute('data-monitor-process-selected')).toBe('true');
    expect(selectedRows[1]?.getAttribute('data-monitor-process-selected')).toBe('false');

    selectedRows[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPanel();

    selectedRows = Array.from(
      host.querySelectorAll('tr[data-monitor-process-selected]'),
    ) as HTMLTableRowElement[];

    expect(selectedRows[0]?.getAttribute('data-monitor-process-selected')).toBe('false');
    expect(selectedRows[1]?.getAttribute('data-monitor-process-selected')).toBe('true');
  });

  it('updates and reorders retained process rows without replacing their input targets', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(makeSnapshot(1, [
      { pid: 101, name: 'worker', cpuPercent: 20 }, { pid: 102, name: 'editor', cpuPercent: 10 },
    ]));
    const dispose = render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    try {
      await flushPanel();
      const rows = () => Array.from(host.querySelectorAll('tr[data-monitor-process-selected]'));
      const [worker, editor] = rows();
      worker!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      rpcMocks.monitor.getSysMonitor.mockResolvedValue(makeSnapshot(2001, [
        { pid: 101, name: 'renamed worker', cpuPercent: 2 }, { pid: 102, name: 'editor', cpuPercent: 75 },
      ]));
      await vi.advanceTimersByTimeAsync(2000);
      expect(rows()[0]).toBe(editor);
      expect(rows()[1]).toBe(worker);
      expect(worker?.textContent).toContain('renamed worker');
      expect(worker?.getAttribute('data-monitor-process-selected')).toBe('true');
      expect(editor?.querySelector('[data-monitor-metric="cpu"]')?.textContent).toBe('75.0');
    } finally { dispose(); }
  });

  it('renders Ask Flower before the destructive Kill action in the row context menu', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(
      makeSnapshot(1, [
        { pid: 4242, name: 'node', cpuPercent: 87.3, memoryBytes: 268_435_456, username: 'alice' },
      ]),
    );

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    const processRow = host.querySelector('tbody tr') as HTMLTableRowElement | null;
    expect(processRow).toBeTruthy();

    processRow?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 56,
    }));
    await flushPanel();

    const menu = host.querySelector('[role="menu"]') as HTMLDivElement | null;
    expect(menu).toBeTruthy();

    const menuButtons = Array.from(menu?.querySelectorAll('button') ?? []) as HTMLButtonElement[];
    expect(menuButtons).toHaveLength(4);
    expect(menuButtons[0]?.textContent).toContain('Ask Flower');
    expect(menuButtons[1]?.textContent).toContain('Copy name');
    expect(menuButtons[2]?.textContent).toContain('Copy PID');
    expect(menuButtons[3]?.textContent).toContain('Kill');
    expect(menuButtons[3]?.className).toContain('text-destructive');
    expect(menu?.querySelectorAll('[role="separator"]')).toHaveLength(1);
  });

  it('copies process name and pid from the row context menu', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(
      makeSnapshot(1, [
        { pid: 4242, name: 'node', cpuPercent: 87.3, memoryBytes: 268_435_456, username: 'alice' },
      ]),
    );

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    const processRow = host.querySelector('tbody tr') as HTMLTableRowElement | null;
    expect(processRow).toBeTruthy();

    processRow?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 40,
      clientY: 56,
    }));
    await flushPanel();

    const copyNameButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Copy name'));
    expect(copyNameButton).toBeTruthy();
    copyNameButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPanel();

    expect(clipboardMocks.writeText).toHaveBeenNthCalledWith(1, 'node');
    expect(notificationMocks.success).toHaveBeenNthCalledWith(1, 'Copied', 'Process name copied to clipboard');

    processRow?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 44,
      clientY: 60,
    }));
    await flushPanel();

    const copyPidButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Copy PID'));
    expect(copyPidButton).toBeTruthy();
    copyPidButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPanel();

    expect(clipboardMocks.writeText).toHaveBeenNthCalledWith(2, '4242');
    expect(notificationMocks.success).toHaveBeenNthCalledWith(2, 'Copied', 'Process PID copied to clipboard');
  });

  it('opens Ask Flower from the row context menu with process snapshot context', async () => {
    rpcMocks.monitor.getSysMonitor.mockResolvedValue(
      makeSnapshot(1_710_000_000_000, [
        { pid: 313, name: 'python', cpuPercent: 42.5, memoryBytes: 134_217_728, username: 'bob' },
      ]),
    );

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    const processRow = host.querySelector('tbody tr') as HTMLTableRowElement | null;
    expect(processRow).toBeTruthy();

    processRow?.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 24,
      clientY: 32,
    }));
    await flushPanel();

    const askFlowerButton = Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Ask Flower'));
    expect(askFlowerButton).toBeTruthy();

    askFlowerButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flushPanel();

    expect(envContextMocks.openFlowerTurnLauncher).toHaveBeenCalledTimes(1);
    expect(envContextMocks.openFlowerTurnLauncher).toHaveBeenCalledWith(
      expect.objectContaining({
        source_surface: 'monitoring',
        context_items: [
          expect.objectContaining({
            kind: 'process_snapshot',
            pid: 313,
            name: 'python',
            username: 'bob',
            cpu_percent: 42.5,
            memory_bytes: 134_217_728,
            platform: 'darwin',
            captured_at_ms: 1_710_000_000_000,
          }),
        ],
      }),
      { x: 24, y: 32 },
    );
  });

  it('applies semantic severity tones to CPU and memory cells', async () => {
    const gibibyte = 1024 ** 3;

    rpcMocks.monitor.getSysMonitor.mockResolvedValue(
      makeSnapshot(1, [
        { pid: 101, name: 'idle', cpuPercent: 9.4, memoryBytes: 512 * 1024 * 1024, username: 'system' },
        { pid: 102, name: 'worker', cpuPercent: 33.3, memoryBytes: 2 * gibibyte, username: 'alice' },
        { pid: 103, name: 'compiler', cpuPercent: 78.8, memoryBytes: 12 * gibibyte, username: 'bob' },
        { pid: 104, name: 'render', cpuPercent: 132.1, memoryBytes: 256 * 1024 * 1024, username: 'carol' },
      ]),
    );

    render(() => <RuntimeMonitorPanel variant="workbench" />, host);
    await flushPanel();

    const getProcessRow = (name: string) => Array.from(host.querySelectorAll('tbody tr')).find((row) => row.textContent?.includes(name)) as HTMLTableRowElement | undefined;

    const idleRow = getProcessRow('idle');
    const workerRow = getProcessRow('worker');
    const compilerRow = getProcessRow('compiler');
    const renderRow = getProcessRow('render');

    expect(idleRow?.querySelector('[data-monitor-metric="cpu"]')?.getAttribute('data-monitor-metric-tone')).toBe('muted');
    expect(idleRow?.querySelector('[data-monitor-metric="cpu"]')?.className).toContain('text-muted-foreground');
    expect(idleRow?.querySelector('[data-monitor-metric="memory"]')?.getAttribute('data-monitor-metric-tone')).toBe('muted');
    expect(idleRow?.querySelector('[data-monitor-metric="memory"]')?.className).toContain('text-muted-foreground');

    expect(workerRow?.querySelector('[data-monitor-metric="cpu"]')?.getAttribute('data-monitor-metric-tone')).toBe('success');
    expect(workerRow?.querySelector('[data-monitor-metric="cpu"]')?.className).toContain('text-success');
    expect(workerRow?.querySelector('[data-monitor-metric="memory"]')?.getAttribute('data-monitor-metric-tone')).toBe('success');
    expect(workerRow?.querySelector('[data-monitor-metric="memory"]')?.className).toContain('text-success');

    expect(compilerRow?.querySelector('[data-monitor-metric="cpu"]')?.getAttribute('data-monitor-metric-tone')).toBe('warning');
    expect(compilerRow?.querySelector('[data-monitor-metric="cpu"]')?.className).toContain('text-warning');
    expect(compilerRow?.querySelector('[data-monitor-metric="memory"]')?.getAttribute('data-monitor-metric-tone')).toBe('warning');
    expect(compilerRow?.querySelector('[data-monitor-metric="memory"]')?.className).toContain('text-warning');

    expect(renderRow?.querySelector('[data-monitor-metric="cpu"]')?.getAttribute('data-monitor-metric-tone')).toBe('error');
    expect(renderRow?.querySelector('[data-monitor-metric="cpu"]')?.className).toContain('text-error');
    expect(renderRow?.querySelector('[data-monitor-metric="memory"]')?.getAttribute('data-monitor-metric-tone')).toBe('muted');
    expect(renderRow?.querySelector('[data-monitor-metric="memory"]')?.className).toContain('text-muted-foreground');
  });
});
