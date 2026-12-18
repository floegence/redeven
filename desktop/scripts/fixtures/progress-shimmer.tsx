import { createMemo, createSignal, onMount } from 'solid-js';
import { render } from 'solid-js/web';
import { FloeProvider, useTheme, builtInShellThemePresets } from '@floegence/floe-webapp-core';
import { EnvironmentSplitActionButton } from '../../src/welcome/App';
import { GatewayEnvironmentList } from '../../src/envcenter/GatewayEnvironmentList';
import { createDesktopI18n } from '../../src/shared/i18n';
import type { DesktopLauncherActionProgress } from '../../src/shared/desktopLauncherIPC';
import type { DesktopComponentTaskProgress } from '../../src/shared/desktopComponentTaskProgress';
import { runtimeLifecycleProgress } from '../../src/shared/desktopRuntimeLifecycleProgress';
import { FlowerProgressIndicator } from '../../../internal/flower_ui/src/chat/FlowerProgressIndicator';
import { FlowerThinkingDisclosure } from '../../../internal/flower_ui/src/FlowerThinkingDisclosure';
import '../../src/welcome/index.css';

function Fixture() {
  const theme = useTheme();
  const [status, setStatus] = createSignal<DesktopLauncherActionProgress['status']>('running');
  const [menuOpen, setMenuOpen] = createSignal(false);
  const [progressOpen, setProgressOpen] = createSignal(false);
  const [cancelCount, setCancelCount] = createSignal(0);
  const [submitting, setSubmitting] = createSignal(false);
  const [transferTask, setTransferTask] = createSignal<DesktopComponentTaskProgress | null>(null);
  const progress = createMemo<DesktopLauncherActionProgress | null>(() => status() === 'succeeded' || submitting() ? null : ({
    action: 'update_environment_runtime', environment_id: 'local-environment', environment_label: 'Local Environment',
    operation_key: 'progress-acceptance', subject_kind: 'local_environment', subject_id: 'local-environment',
    started_at_unix_ms: Date.now(), status: status(), phase: 'starting_runtime_process', title: 'Updating runtime', detail: 'Preparing runtime',
    active_progress_surface: 'runtime_lifecycle', cancelable: true,
    lifecycle_progress: runtimeLifecycleProgress({
      location: transferTask() ? 'ssh_host' : 'local_host', operation: 'update',
      phase: transferTask() ? 'preparing_runtime_package' : 'starting_runtime_process',
      targetID: 'local-environment', targetLabel: 'Local Environment',
      ...(transferTask() ? { stepStates: [
        { id: 'checking_host', status: 'succeeded' },
        { id: 'checking_runtime_package', status: 'succeeded' },
        { id: 'detecting_platform', status: 'succeeded' },
        { id: 'preparing_runtime_package', status: 'running', tasks: [transferTask()!] },
        { id: 'installing_runtime_package', status: 'pending' },
        { id: 'starting_runtime_process', status: 'pending' },
        { id: 'checking_runtime_service', status: 'pending' },
        { id: 'runtime_ready', status: 'pending' },
      ] } : {}),
    }),
  }));
  const active = () => ['running', 'canceling', 'cleanup_running'].includes(status() ?? '');
  onMount(() => Object.assign(window, { progressFixture: { theme, themes: builtInShellThemePresets, setStatus, setSubmitting, setTransferTask, cancelCount } }));
  return <main class="redeven-welcome-surface" style={{ padding: '180px 48px 48px', 'min-height': '100vh' }}>
    <section class="redeven-environment-card" style={{ padding: '24px', width: '350px', 'margin-bottom': '32px' }}>
      <h2 style={{ 'margin-bottom': '24px' }}>Local Environment</h2>
      <EnvironmentSplitActionButton
        i18n={createDesktopI18n('zh-CN')}
        environmentID="local-environment" environmentLabel="Local Environment"
        presentation={{ kind: 'split_button', primary_action: { intent: 'open', label: 'Open window', enabled: true, variant: 'default' }, menu_button_label: 'Environment actions', menu_actions: [{ id: 'refresh', label: 'Refresh status', action: { intent: 'refresh_runtime', label: 'Refresh status', enabled: true, variant: 'default' } }] }}
        menuOpen={menuOpen()} onMenuOpenChange={setMenuOpen} guidanceOpen={false} onGuidanceOpenChange={() => undefined}
        progressOpen={progressOpen()} onProgressOpenChange={setProgressOpen} guidanceSession={null}
        operationState={{ activeProgress: active() ? progress() : null, panelProgress: progress(), openProgress: null, runtimeLifecycleProgress: progress(), reinstallTargetProgress: null, isSubmitting: submitting(), actionsDisabled: submitting() || active() }}
        cancelOperation={() => { setCancelCount(c => c + 1); setStatus('canceling'); }} dismissOperation={() => undefined}
        copyOperationDiagnostics={() => undefined} refreshEnvironmentRuntime={() => undefined} runDesktopUpdateHandoff={async () => undefined}
        onRunAction={() => undefined} onRunGuidanceAction={() => undefined}
      />
    </section>
    <GatewayEnvironmentList i18n={createDesktopI18n('zh-CN')} disabled={false} open={() => undefined}
      environments={[{ id: 'member', connection_id: 'gateway', gateway_env_id: 'remote', label: 'Gateway Environment',
        runtime_operations: { open: { availability: 'available' } } }]}
      progress={[{ action: 'open_gateway_environment', connection_id: 'gateway', environment_id: 'member', status: status() }]} />
    <div class="flower-component-shell" style={{ display: 'block', padding: '24px', width: '700px' }}>
      <FlowerThinkingDisclosure contentID="progress" content={() => ''} live={active} liveConfirmed={active}
        label={() => 'Thinking'} expandLabel={() => 'Expand'} collapseLabel={() => 'Collapse'} contentBody={() => null} />
      <div class="flower-model-status-lane"><FlowerProgressIndicator progress={active() ? { kind: 'waiting_response', runID: 'run-acceptance' } : null} label="正在等待模型响应..." /></div>
    </div>
  </main>;
}

render(() => <FloeProvider config={{ storage: { enabled: false }, theme: { shellPresets: builtInShellThemePresets, defaultTheme: 'light', defaultSurfaceStyle: 'soft-neumorphic' } }}><Fixture /></FloeProvider>, document.getElementById('root')!);
