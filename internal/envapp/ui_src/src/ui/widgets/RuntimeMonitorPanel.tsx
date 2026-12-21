import { registerFlowerPageReader } from '../flower/FlowerContextSource';
import type { FlowerPageContextRegistrar } from '../flower/flowerPageContext';
import { FeedbackIndicator, Button, MonitoringChart } from '@floegence/floe-webapp-core/ui';
import { writeTextToClipboard } from '../utils/clipboard';
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, untrack } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { useNotification } from '@floegence/floe-webapp-core';
import { Copy, Trash } from '@floegence/floe-webapp-core/icons';
import { Panel, PanelContent } from '@floegence/floe-webapp-core/layout';
import { useProtocol } from '@floegence/floe-webapp-protocol';
import { RediContextMenuIcon } from '../icons/RediSoftAuraIcon';
import { sortContextActionMenuItems } from '../contextActions/menu';
import { useRedevenRpc, type ActiveSession, type SysMonitorProcessInfo, type SysMonitorSnapshot, type SysMonitorSortBy } from '../protocol/redeven_v1';
import { useEnvContext } from '../pages/EnvContext';
import {
  buildMonitorProcessFlowerTurnLauncherIntent,
  formatMonitorProcessBytes,
  monitorProcessDisplayLabel,
} from '../utils/monitorProcessAskFlower';
import {
  getMonitorProcessCpuUsagePresentation,
  getMonitorProcessMemoryUsagePresentation,
} from '../utils/monitorProcessUsageTone';
import { isPermissionDeniedError } from '../utils/permission';
import { isInternalEnvAppSessionKind } from '../services/floeproxyContract';
import { REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchWheelInteractive';
import { FloatingContextMenu, type FloatingContextMenuItem } from './FloatingContextMenu';
import { PermissionEmptyState } from './PermissionEmptyState';
import { ActivityPageLoading } from '../primitives/ActivityPageLoading';
import { redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';
import { useI18n } from '../i18n';
import { formatSpeed, resolveNetworkAxis } from '../utils/monitorNetworkSpeed';

export type RuntimeMonitorPanelVariant = 'page' | 'workbench';

export interface RuntimeMonitorPanelProps {
  registerPageContext?: FlowerPageContextRegistrar;
  variant?: RuntimeMonitorPanelVariant;
}

type chart_sample = {
  ts: number;
  cpu: number;
  cpuCores: number;
  netIn: number;
  netOut: number;
};

function formatTimeLabel(ts: number): string {
  const d = new Date(Number(ts ?? 0));
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatDateTime(ms: number, formatter: (value: Date | number | string) => string): string {
  const v = Number(ms ?? 0);
  if (!Number.isFinite(v) || v <= 0) return '';
  try {
    return formatter(v);
  } catch {
    return String(v);
  }
}

function formatSessionPerm(s: ActiveSession): string {
  const parts: string[] = [];
  if (s.canRead) parts.push('R');
  if (s.canWrite) parts.push('W');
  if (s.canExecute) parts.push('X');
  return parts.length > 0 ? parts.join('') : '-';
}

function formatAppLabel(floeApp: string, i18n: ReturnType<typeof useI18n>): string {
  const v = String(floeApp ?? '').trim();
  if (v === 'com.floegence.redeven.agent') return i18n.t('runtimeMonitor.runtimeApp');
  if (v === 'com.floegence.redeven.code') return i18n.t('runtimeMonitor.codeApp');
  if (v === 'com.floegence.redeven.portforward') return i18n.t('runtimeMonitor.portForwardApp');
  return v || '-';
}

function normalizeProcessPid(value: unknown): number | null {
  const pid = Math.trunc(Number(value ?? 0));
  return Number.isFinite(pid) && pid > 0 ? pid : null;
}

export function RuntimeMonitorPanel(props: RuntimeMonitorPanelProps) {
  const protocol = useProtocol();
  const rpc = useRedevenRpc();
  const ctx = useEnvContext();
  const notify = useNotification();
  const i18n = useI18n();
  let readingsFocus: HTMLSpanElement | undefined;
  let sessionsHeading: HTMLDivElement | undefined;
  let panel!: HTMLDivElement;
  const [visible, setVisible] = createSignal(typeof IntersectionObserver === 'undefined');
  onMount(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => setVisible(entries[entries.length - 1].isIntersecting));
    observer.observe(panel);
    onCleanup(() => observer.disconnect());
  });

  const [sortBy, setSortBy] = createSignal<SysMonitorSortBy>('cpu');
  const [showInternalSessions, setShowInternalSessions] = createSignal(false);
  const [latestData, setData] = createSignal<SysMonitorSnapshot | null>(null);
  const data = createMemo<SysMonitorSnapshot | null>(previous => visible() ? latestData() : previous, null);
  const [error, setError] = createSignal<string | null>(null);
  const [latestSessions, setSessions] = createSignal<ActiveSession[] | null>(null);
  const sessions = createMemo<ActiveSession[] | null>(previous => visible() ? latestSessions() : previous, null);
  const [sessionsError, setSessionsError] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(false);
  const [readDenied, setReadDenied] = createSignal(false);
  const [killingPid, setKillingPid] = createSignal<number | null>(null);
  const [selectedProcessPid, setSelectedProcessPid] = createSignal<number | null>(null);
  const [processContextMenu, setProcessContextMenu] = createSignal<{
    x: number;
    y: number;
    process: SysMonitorProcessInfo;
    snapshot: Pick<SysMonitorSnapshot, 'platform' | 'timestampMs'> | null;
  } | null>(null);

  const maxPoints = 60;
  const [history, setHistory] = createSignal<chart_sample[]>([]);
  const sample = () => history().at(-1);
  const [chartToken, setChartToken] = createSignal(0);

  registerFlowerPageReader(() => ({
    sort: sortBy(), show_internal_sessions: showInternalSessions(),
    ...(!noRead() && latestData() ? {
      readings: { sampled_at_ms: latestData()!.timestampMs, cpu_percent: latestData()!.cpuUsage, cpu_cores: latestData()!.cpuCores,
        memory_used_bytes: latestData()!.memoryUsedBytes, memory_total_bytes: latestData()!.memoryTotalBytes,
        network_received_bytes_per_second: latestData()!.networkSpeedReceived, network_sent_bytes_per_second: latestData()!.networkSpeedSent },
    } : {}),
  }), props.registerPageContext);

  // Sort client-side as a safety net in case the runtime-side ordering changes.
  const [processRows, setProcessRows] = createStore<SysMonitorProcessInfo[]>([]);
  createEffect(() => {
    const list = data()?.processes ?? [];
    const copied = list.map(process => ({ ...process }));
    const mode = sortBy();
    copied.sort((a, b) => {
      const ac = Number(a?.cpuPercent ?? 0);
      const bc = Number(b?.cpuPercent ?? 0);
      const am = Number(a?.memoryBytes ?? 0);
      const bm = Number(b?.memoryBytes ?? 0);
      return mode === 'memory' ? (bm - am) : (bc - ac);
    });
    setProcessRows(reconcile(copied, { key: 'pid' }));
  });

  const isInternalSession = (s: ActiveSession): boolean => isInternalEnvAppSessionKind(s.sessionKind);

  const sortedSessions = createMemo<ActiveSession[]>(() => {
    const list = sessions() ?? [];
    const copied = [...list];
    copied.sort((a, b) => Number(b?.connectedAtUnixMs ?? 0) - Number(a?.connectedAtUnixMs ?? 0));
    return copied;
  });

  const internalSessionsCount = createMemo(() => sortedSessions().filter(isInternalSession).length);

  const visibleSessions = createMemo<ActiveSession[]>(() => {
    const list = sortedSessions();
    if (showInternalSessions()) return list;
    return list.filter((s) => !isInternalSession(s));
  });

  const copy = async (label: string, value: string) => {
    const v = String(value ?? '').trim();
    if (!v) return;
    try {
      await writeTextToClipboard(v);
      notify.success(i18n.t('runtimeMonitor.copiedTitle'), i18n.t('runtimeMonitor.copiedMessage', { label }));
    } catch {
      notify.error(i18n.t('runtimeMonitor.copyFailedTitle'), i18n.t('runtimeMonitor.clipboardPermissionDenied'));
    }
  };

  const isConnected = () => protocol.status() === 'connected' && !!protocol.session?.();

  const permissionReady = () => ctx.env.state === 'ready';
  const canRead = () => Boolean(ctx.env()?.permissions?.can_read);
  const canExecute = () => Boolean(ctx.env()?.permissions?.can_execute);
  const noRead = createMemo(() => readDenied() || (permissionReady() && !canRead()));

  const POLL_MS = 2000;
  const CHART_RESET_THRESHOLD_MS = 30_000;

  let pollTimer: number | undefined;
  let reqSeq = 0;
  let lastSampleTs: number | null = null;
  let fetchInFlight: Promise<void> | null = null;
  let queuedFetchOpts: { silent?: boolean } | null = null;

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = undefined;
    }
    reqSeq += 1;
  };

  const fetchOnce = async (opts: { silent?: boolean } = {}) => {
    if (!isConnected() || noRead()) return;
    if (fetchInFlight) {
      queuedFetchOpts = {
        silent: Boolean(queuedFetchOpts?.silent ?? true) && Boolean(opts.silent),
      };
      return;
    }

    const seq = ++reqSeq;
    const run = (async () => {
      if (!opts.silent) setLoading(true);

      try {
        if (seq !== reqSeq) return;

        const [monitorRes, sessionsRes] = await Promise.allSettled([
          rpc.monitor.getSysMonitor({ sortBy: sortBy() }),
          rpc.sessions.listActiveSessions(),
        ]);

        if (seq !== reqSeq) return;

        if (monitorRes.status === 'fulfilled') {
          setError(null);
          const resp = monitorRes.value;
          const ts = Number(resp.timestampMs ?? 0);
          const prevTs = lastSampleTs;
          lastSampleTs = ts;

          if (prevTs !== null) {
            const gap = ts - prevTs;
            if (gap > CHART_RESET_THRESHOLD_MS || gap < 0) {
              setHistory([]);
              setChartToken((v) => v + 1);
            }
          }

          setData(resp);
          setHistory(previous => [...previous.slice(1 - maxPoints), {
            ts,
            cpu: Math.max(0, Math.min(100, Number(resp.cpuUsage ?? 0))),
            cpuCores: Number(resp.cpuCores ?? 0),
            netIn: Math.max(0, Number(resp.networkSpeedReceived ?? 0)),
            netOut: Math.max(0, Number(resp.networkSpeedSent ?? 0)),
          }]);
        } else {
          const e = monitorRes.reason;
          if (isPermissionDeniedError(e, 'read')) {
            setReadDenied(true);
            setError(null);
            setSessionsError(null);
            return;
          }
          setError(e instanceof Error ? e.message : String(e));
        }

        if (sessionsRes.status === 'fulfilled') {
          setSessionsError(null);
          setSessions(Array.isArray(sessionsRes.value?.sessions) ? sessionsRes.value.sessions : []);
        } else {
          const e = sessionsRes.reason;
          setSessionsError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (seq === reqSeq) setLoading(false);
      }
    })();

    fetchInFlight = run;
    try {
      await run;
    } finally {
      if (fetchInFlight === run) {
        fetchInFlight = null;
      }
      if (queuedFetchOpts) {
        const nextOpts = queuedFetchOpts;
        queuedFetchOpts = null;
        queueMicrotask(() => void fetchOnce(nextOpts));
      }
    }
  };

  const startPolling = () => {
    stopPolling();
    if (!isConnected() || noRead()) return;

    untrack(() => void fetchOnce({ silent: false }));

    pollTimer = window.setInterval(() => {
      void fetchOnce({ silent: true });
    }, POLL_MS);
  };

  createEffect(() => {
    const connected = isConnected();
    const _sortBy = sortBy();
    const denied = noRead();

    if (!connected || denied) {
      stopPolling();
      return;
    }

    setHistory([]);
    setChartToken((v) => v + 1);
    startPolling();
  });

  createEffect(() => {
    // Avoid "error-looking" UI when a capability is intentionally not granted.
    if (protocol.status() !== 'connected' || noRead()) {
      setLoading(false);
      setError(null);
      setSessionsError(null);
    }
  });

  createEffect(() => {
    // Reset when disconnected so users can reconnect after policy changes.
    if (protocol.status() !== 'connected') {
      setReadDenied(false);
    }
  });

  createEffect(() => {
    const selectedPid = selectedProcessPid();
    if (selectedPid === null) return;
    if (!processRows.some((process) => normalizeProcessPid(process.pid) === selectedPid)) {
      setSelectedProcessPid(null);
    }
  });

  onCleanup(() => stopPolling());

  const openProcessContextMenu = (event: MouseEvent, process: SysMonitorProcessInfo) => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedProcessPid(normalizeProcessPid(process.pid));
    const snapshot = data();
    setProcessContextMenu({
      x: event.clientX,
      y: event.clientY,
      process: { ...process },
      snapshot: snapshot ? { platform: snapshot.platform, timestampMs: snapshot.timestampMs } : null,
    });
  };

  const handleKillProcess = async () => {
    const menu = processContextMenu();
    if (!menu) return;

    if (!canExecute()) {
      setProcessContextMenu(null);
      return;
    }

    const pid = normalizeProcessPid(menu.process.pid);
    if (pid === null) {
      setProcessContextMenu(null);
      notify.error(i18n.t('runtimeMonitor.killFailedTitle'), i18n.t('runtimeMonitor.invalidProcessPid'));
      return;
    }
    if (killingPid() === pid) {
      setProcessContextMenu(null);
      return;
    }

    const label = monitorProcessDisplayLabel({ pid, name: menu.process.name });
    setProcessContextMenu(null);
    setKillingPid(pid);

    try {
      const resp = await rpc.monitor.killProcess({ pid });
      if (!resp.ok) {
        throw new Error(i18n.t('runtimeMonitor.killNotAcknowledged', { pid }));
      }
      notify.success(i18n.t('runtimeMonitor.processKilledTitle'), i18n.t('runtimeMonitor.processKilledMessage', { label }));
      await fetchOnce({ silent: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      notify.error(i18n.t('runtimeMonitor.killFailedTitle'), message || i18n.t('runtimeMonitor.killPidFailed', { pid }));
    } finally {
      setKillingPid((current) => (current === pid ? null : current));
    }
  };

  const handleCopyProcessName = async () => {
    const menu = processContextMenu();
    if (!menu) return;
    setProcessContextMenu(null);
    await copy(i18n.t('runtimeMonitor.processNameLabel'), menu.process.name);
  };

  const handleCopyProcessPid = async () => {
    const menu = processContextMenu();
    if (!menu) return;

    const pid = normalizeProcessPid(menu.process.pid);
    setProcessContextMenu(null);
    if (pid === null) {
      notify.error(i18n.t('runtimeMonitor.copyFailedTitle'), i18n.t('runtimeMonitor.invalidProcessPid'));
      return;
    }
    await copy(i18n.t('runtimeMonitor.processPidLabel'), String(pid));
  };

  const buildProcessContextMenuItems = (menu: NonNullable<ReturnType<typeof processContextMenu>>): FloatingContextMenuItem[] => [
    ...sortContextActionMenuItems<FloatingContextMenuItem>([
      {
        id: 'ask-flower',
        kind: 'action',
        label: i18n.t('runtimeMonitor.askFlower'),
        icon: RediContextMenuIcon,
        onSelect: handleAskFlowerFromProcess,
      },
      {
        id: 'copy-name',
        kind: 'action',
        label: i18n.t('runtimeMonitor.copyName'),
        icon: Copy,
        onSelect: () => {
          void handleCopyProcessName();
        },
      },
      {
        id: 'copy-pid',
        kind: 'action',
        label: i18n.t('runtimeMonitor.copyPid'),
        icon: Copy,
        onSelect: () => {
          void handleCopyProcessPid();
        },
      },
    ]),
    {
      id: 'primary-secondary-separator',
      kind: 'separator',
    },
    {
      id: 'kill',
      kind: 'action',
      label: i18n.t('runtimeMonitor.kill'),
      icon: Trash,
      onSelect: () => {
        void handleKillProcess();
      },
      disabled: killingPid() === menu.process.pid,
      disabledReason: canExecute() ? undefined : i18n.t('runtimeMonitor.killExecuteRequired'),
      destructive: true,
    },
  ];

  const handleAskFlowerFromProcess = () => {
    const menu = processContextMenu();
    if (!menu) return;

    const anchor = { x: menu.x, y: menu.y };
    setProcessContextMenu(null);
    ctx.openFlowerTurnLauncher(
      buildMonitorProcessFlowerTurnLauncherIntent({
        process: menu.process,
        snapshot: menu.snapshot,
      }),
      anchor,
    );
  };

  const chartUpdates = (values: (reading: chart_sample) => number[]) => {
    let last = untrack(sample);
    return () => {
      const reading = sample();
      if (!reading || reading === last) return null;
      last = reading;
      return { values: values(reading), label: formatTimeLabel(reading.ts) };
    };
  };

  const cpuSeries = () => [
    { name: i18n.t('runtimeMonitor.cpuUsage'), data: untrack(history).map(point => point.cpu), color: 'var(--redeven-runtime-monitor-cpu-line)' },
  ];
  const networkSeries = () => [
    { name: i18n.t('runtimeMonitor.download'), data: untrack(history).map(point => point.netIn), color: 'var(--redeven-runtime-monitor-download-line)' },
    { name: i18n.t('runtimeMonitor.upload'), data: untrack(history).map(point => point.netOut), color: 'var(--redeven-runtime-monitor-upload-line)' },
  ];

  const formatPercent = (value: number) => `${Number(value ?? 0).toFixed(2).replace(/\.?0+$/, '')}%`;

  const containerClass = () => (
    props.variant === 'workbench'
      ? `runtime-monitor-panel h-full min-h-0 overflow-auto p-2 ${redevenSurfaceRoleClass('main')}`
      : `runtime-monitor-panel h-full min-h-0 overflow-auto p-3 ${redevenSurfaceRoleClass('main')}`
  );

  const cpuSummary = () => {
    const s = sample();
    if (!s) return '';
    const cpu = Number.isFinite(s.cpu) ? s.cpu : 0;
    const cores = Number.isFinite(s.cpuCores) ? s.cpuCores : 0;
    return `${cpu.toFixed(1)}% | ${cores} cores`;
  };

  const netSummary = () => {
    const s = sample();
    if (!s) return '';
    return `In: ${formatSpeed(s.netIn)} | Out: ${formatSpeed(s.netOut)}`;
  };

  const RetryReadings = () => <Button size="sm" variant="outline" loading={loading()} disabled={loading()} onClick={() => void fetchOnce()}>{i18n.t('common.actions.retry')}</Button>;

  const activeSortClass = 'bg-[var(--floe-state-selected)] text-[var(--redeven-selection-ink)]';
  const inactiveSortClass = 'text-muted-foreground hover:text-foreground hover:bg-muted/50';

  return (
    <div ref={panel} {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS} class={containerClass()}>
      <Show
        when={!noRead()}
        fallback={
          <PermissionEmptyState
            variant={props.variant === 'workbench' ? 'workbench' : 'page'}
            title={i18n.t('runtimeMonitor.permissionTitle')}
            description={i18n.t('runtimeMonitor.permissionDescription')}
          />
        }
      >
        <Show when={data() || error()} fallback={<ActivityPageLoading />}>
        <div class="@container max-w-7xl mx-auto space-y-3 h-full flex flex-col">
          <Show when={!data() && error()}>
            <Panel class="border-error/40">
              <PanelContent class="p-3 text-xs">
                <div class="text-error font-medium">{i18n.t('runtimeMonitor.monitorRequestFailed')}</div>
                <div role="alert" class="text-muted-foreground break-words my-2">{error()}</div><RetryReadings />
              </PanelContent>
            </Panel>
          </Show>

        <div class="grid grid-cols-1 @min-[62rem]:grid-cols-2 gap-3 flex-shrink-0">
          <Panel class="overflow-hidden">
            <PanelContent class="p-3 space-y-2">
              <For each={visible() ? [chartToken()] : []}>
                {() => { const update = chartUpdates(reading => [reading.cpu]); return (
                  <MonitoringChart
                    title={i18n.t('runtimeMonitor.cpuUsage')}
                    headerMeta={<span class="inline-flex items-center gap-2"><span ref={readingsFocus} tabIndex={-1} class="text-[11px] text-muted-foreground tabular-nums">{cpuSummary()}</span><FeedbackIndicator label={i18n.t('runtimeMonitor.monitorRequestFailed')} closeLabel={i18n.t('common.actions.close')} restoreFocus={() => readingsFocus} entries={data() && error() ? [{ id: 'monitor', severity: 'error', summary: i18n.t('runtimeMonitor.monitorRequestFailed'), detail: error(), actions: <RetryReadings /> }] : []} /></span>}
                    series={cpuSeries()}
                    labels={untrack(history).map(point => formatTimeLabel(point.ts))}
                    height={140}
                    maxPoints={maxPoints}
                    realtime
                    updateInterval={POLL_MS}
                    onUpdate={update}
                    showLegend={false}
                    yMin={0}
                    yMax={100}
                    smooth={false}
                    formatYTick={(v) => `${Math.round(v)}%`}
                    formatTooltipValue={(v) => formatPercent(v)}
                    maxXAxisLabels={6}
                  />
                ); }}
              </For>
            </PanelContent>
          </Panel>

          <Panel class="overflow-hidden">
            <PanelContent class="p-3 space-y-2">
              <For each={visible() ? [chartToken()] : []}>
                {() => { const update = chartUpdates(reading => [reading.netIn, reading.netOut]); return (
                  <MonitoringChart
                    title={i18n.t('runtimeMonitor.networkTraffic')}
                    headerMeta={<span class="text-[11px] text-muted-foreground tabular-nums">{netSummary()}</span>}
                    series={networkSeries()}
                    labels={untrack(history).map(point => formatTimeLabel(point.ts))}
                    height={140}
                    maxPoints={maxPoints}
                    realtime
                    updateInterval={POLL_MS}
                    onUpdate={update}
                    showLegend
                    yMin={0}
                    smooth={false}
                    resolveYAxis={resolveNetworkAxis}
                    formatTooltipValue={(v) => formatSpeed(v)}
                    maxXAxisLabels={6}
                  />
                ); }}
              </For>
            </PanelContent>
          </Panel>
        </div>

        {/* Active Sessions has many columns; stack it below Top Processes to avoid a cramped layout. */}
        <div class="flex flex-col gap-3 flex-1 min-h-0">
          <Panel class="flex flex-col flex-1 min-h-[220px] overflow-hidden">
            <PanelContent class="p-3 flex flex-col flex-1 min-h-0">
              <div class="flex items-center justify-between gap-3 mb-2 flex-shrink-0">
                <div class="text-xs font-medium">{i18n.t('runtimeMonitor.topProcesses')}</div>
                <div class="flex items-center gap-1">
                  <span class="text-[11px] text-muted-foreground mr-1">{i18n.t('runtimeMonitor.sortLabel')}</span>
                  <button
                    type="button"
                    onClick={() => setSortBy('cpu')}
                    class={`px-2 py-0.5 text-[11px] rounded transition-colors ${sortBy() === 'cpu' ? activeSortClass : inactiveSortClass}`}
                  >
                    CPU
                  </button>
                  <button
                    type="button"
                    onClick={() => setSortBy('memory')}
                    class={`px-2 py-0.5 text-[11px] rounded transition-colors ${sortBy() === 'memory' ? activeSortClass : inactiveSortClass}`}
                  >
                    {i18n.t('runtimeMonitor.memory')}
                  </button>
                </div>
              </div>

              <div {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS} class="flex-1 min-h-0 overflow-auto rounded border border-border bg-background">
                <table class="w-full text-[length:var(--floe-type-control)] leading-[var(--floe-line-control)] relative">
                  <thead class="sticky top-0 bg-background z-10">
                    <tr class="border-b border-border/60">
                      <th class="text-left py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.pid')}</th>
                      <th class="text-left py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.name')}</th>
                      <th class="text-right py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.cpuPercent')}</th>
                      <th class="text-right py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.memory')}</th>
                      <th class="text-left py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.user')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <Show when={processRows.length > 0} fallback={
                      <tr>
                        <td colSpan={5} class="py-6 px-2 text-[11px] text-muted-foreground text-center">
                          {loading() ? i18n.t('runtimeMonitor.loading') : i18n.t('runtimeMonitor.noProcessData')}
                        </td>
                      </tr>
                    }>
                      <For each={processRows}>
                        {(proc) => {
                          const cpuPresentation = createMemo(() => getMonitorProcessCpuUsagePresentation(Number(proc.cpuPercent ?? 0)));
                          const memoryPresentation = createMemo(() => getMonitorProcessMemoryUsagePresentation(Number(proc.memoryBytes ?? 0)));
                          const pid = normalizeProcessPid(proc.pid);
                          const selected = () => {
                            const activePid = selectedProcessPid();
                            return activePid !== null && activePid === pid;
                          };
                          return (
                            <tr
                              class={`h-[var(--floe-row-height)] border-b border-border/40 cursor-pointer transition-colors ${selected() ? 'bg-[var(--floe-state-selected)] hover:bg-[var(--floe-state-selected)]' : 'hover:bg-muted/30'}`}
                              data-monitor-process-selected={selected() ? 'true' : 'false'}
                              onClick={() => setSelectedProcessPid(pid)}
                              onContextMenu={(event) => openProcessContextMenu(event, proc)}
                              title={i18n.t('runtimeMonitor.rowActionsHint')}
                            >
                              <td class="py-1 px-2 font-mono text-[11px] text-muted-foreground">{proc.pid}</td>
                              <td class="py-1 px-2 truncate max-w-[220px]" title={proc.name}>{proc.name}</td>
                              <td
                                class={`py-1 px-2 text-right font-mono tabular-nums ${cpuPresentation().className}`}
                                data-monitor-metric="cpu"
                                data-monitor-metric-tone={cpuPresentation().tone}
                              >
                                {Number(proc.cpuPercent ?? 0).toFixed(1)}
                              </td>
                              <td
                                class={`py-1 px-2 text-right font-mono tabular-nums ${memoryPresentation().className}`}
                                data-monitor-metric="memory"
                                data-monitor-metric-tone={memoryPresentation().tone}
                              >
                                {formatMonitorProcessBytes(Number(proc.memoryBytes ?? 0))}
                              </td>
                              <td class="py-1 px-2 truncate max-w-[160px] text-muted-foreground" title={proc.username}>{proc.username}</td>
                            </tr>
                          );
                        }}
                      </For>
                    </Show>
                  </tbody>
                </table>
              </div>
            </PanelContent>
          </Panel>

          <Panel class="flex flex-col flex-1 min-h-[220px] overflow-hidden">
            <PanelContent class="p-3 flex flex-col flex-1 min-h-0">
              <div class="flex items-center justify-between gap-3 mb-2 flex-shrink-0">
                <div ref={sessionsHeading} tabIndex={-1} class="text-xs font-medium">{i18n.t('runtimeMonitor.activeSessions')}</div>
                <div class="flex items-center gap-2">
                  <FeedbackIndicator label={i18n.t('runtimeMonitor.activeSessions')} closeLabel={i18n.t('common.actions.close')} restoreFocus={() => sessionsHeading} entries={sessions() !== null && sessionsError() ? [{ id: 'sessions', severity: 'error', summary: sessionsError()!, actions: <RetryReadings /> }] : []} />
                  <Show when={internalSessionsCount() > 0}>
                    <button
                      type="button"
                      onClick={() => setShowInternalSessions((v) => !v)}
                      class={`px-2 py-0.5 text-[11px] rounded transition-colors ${showInternalSessions() ? activeSortClass : inactiveSortClass}`}
                      title={showInternalSessions() ? i18n.t('runtimeMonitor.hideInternalSessions') : i18n.t('runtimeMonitor.showInternalSessions')}
                    >
                      {showInternalSessions() ? i18n.t('runtimeMonitor.hideInternal') : i18n.t('runtimeMonitor.showInternal')} ({internalSessionsCount()})
                    </button>
                  </Show>
                  <div class="text-[11px] text-muted-foreground tabular-nums">{visibleSessions().length}</div>
                </div>
              </div>


              <div {...REDEVEN_WORKBENCH_LOCAL_SCROLL_VIEWPORT_PROPS} class="flex-1 min-h-0 overflow-auto rounded border border-border bg-background">
                <table class="w-full text-[length:var(--floe-type-control)] leading-[var(--floe-line-control)] relative">
                  <thead class="sticky top-0 bg-background z-10">
                    <tr class="border-b border-border/60">
                      <th class="text-left py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.user')}</th>
                      <th class="text-left py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.app')}</th>
                      <th class="text-left py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.codeSpace')}</th>
                      <th class="text-left py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.connected')}</th>
                      <th class="text-center py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.permissionShort')}</th>
                      <th class="text-left py-1 px-2 font-medium text-muted-foreground">{i18n.t('runtimeMonitor.channel')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <Show when={visibleSessions().length > 0} fallback={
                      <tr>
                        <td colSpan={6} class="py-6 px-2 text-[11px] text-muted-foreground text-center">
                          <Show when={sessions() === null && sessionsError()} fallback={loading() ? i18n.t('runtimeMonitor.loading') : i18n.t('runtimeMonitor.noActiveSessions')}><div role="alert" class="space-y-2 text-error"><p>{sessionsError()}</p><RetryReadings /></div></Show>
                        </td>
                      </tr>
                    }>
                      <For each={visibleSessions()}>
                        {(sess) => {
                          const email = String(sess.userEmail ?? '').trim();
                          const uid = String(sess.userPublicID ?? '').trim();
                          const userLabel = email || uid || '-';
                          const appLabel = formatAppLabel(sess.floeApp, i18n);
                          const codeSpace = String(sess.codeSpaceID ?? '').trim();
                          const connected = formatDateTime(sess.connectedAtUnixMs, i18n.formatDateTime);
                          return (
                            <tr class="h-[var(--floe-row-height)] border-b border-border/40 hover:bg-muted/30 transition-colors">
                              <td class="py-1 px-2 min-w-0">
                                <div class="truncate max-w-[240px]" title={email || uid}>{userLabel}</div>
                                <Show when={email && uid}>
                                  <div class="text-[11px] text-muted-foreground font-mono truncate max-w-[240px]" title={uid}>
                                    {uid}
                                  </div>
                                </Show>
                              </td>
                              <td class="py-1 px-2 font-mono truncate max-w-[240px]" title={sess.floeApp}>{appLabel}</td>
                              <td class="py-1 px-2 font-mono truncate max-w-[160px]" title={codeSpace}>{codeSpace || '-'}</td>
                              <td class="py-1 px-2 whitespace-nowrap tabular-nums">{connected || '-'}</td>
                              <td class="py-1 px-2 text-center font-mono tabular-nums">{formatSessionPerm(sess)}</td>
                              <td class="py-1 px-2 font-mono truncate max-w-[240px]" title={sess.channelId}>
                                <button type="button" class="hover:underline" onClick={() => void copy(i18n.t('runtimeMonitor.channelIdLabel'), sess.channelId)}>
                                  {sess.channelId}
                                </button>
                              </td>
                            </tr>
                          );
                        }}
                      </For>
                    </Show>
                  </tbody>
                </table>
              </div>
            </PanelContent>
          </Panel>
        </div>
        </div>

        </Show>
        <Show when={processContextMenu()} keyed>
          {(menu) => (
            <FloatingContextMenu
              x={menu.x}
              y={menu.y}
              ariaLabel={i18n.t('runtimeMonitor.topProcesses')}
              items={buildProcessContextMenuItems(menu)}
              onDismiss={() => setProcessContextMenu(null)}
            />
          )}
        </Show>
      </Show>
    </div>
  );
}
