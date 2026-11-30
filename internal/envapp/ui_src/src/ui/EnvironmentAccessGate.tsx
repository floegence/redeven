import { Lock } from '@floegence/floe-webapp-core/icons';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Loader2 } from 'lucide-solid';
import { Show, createMemo, type JSX } from 'solid-js';
import { useI18n } from './i18n';

export type AccessGatePhase =
  | 'checking'
  | 'unlock_required'
  | 'resuming'
  | 'resume_blocked'
  | 'ready';

const ACCESS_GATE_IDS = {
  title: 'redeven-access-gate-title',
  description: 'redeven-access-gate-description',
  passwordInput: 'redeven-access-password',
  error: 'redeven-access-error',
} as const;

export type AccessGateFeedback = Readonly<{ message: string; invalidInput: boolean }>;

export type EnvironmentAccessGateProps = Readonly<{
  phase: AccessGatePhase;
  secondFactor?: boolean;
  recoveryCode?: boolean;
  onToggleRecovery?: () => void;
  onBackToPassword?: () => void;
  local: boolean;
  environmentName: string;
  pending: boolean;
  unlocking: boolean;
  recoveryBusy: boolean;
  retryActive: boolean;
  retryDuration: string;
  password: string;
  feedback: AccessGateFeedback | null;
  languageMenu: JSX.Element;
  inputRef: (input: HTMLInputElement) => void;
  onPasswordInput: (value: string) => void;
  onSubmit: (event: SubmitEvent) => Promise<void>;
  onRetry: () => Promise<void>;
  onReload: () => void;
}>;

export function EnvironmentAccessGate(props: EnvironmentAccessGateProps) {
  const i18n = useI18n();
  const busy = () => props.phase === 'checking' || props.phase === 'resuming';
  const recoveryBlocked = () => props.phase === 'resume_blocked';
  const title = createMemo(() => {
    switch (props.phase) {
      case 'checking':
        return i18n.t('accessGate.checkingTitle');
      case 'resuming':
        return i18n.t('accessGate.resumingTitle');
      case 'resume_blocked':
        return i18n.t('accessGate.resumeBlockedTitle');
      case 'unlock_required':
        if (props.secondFactor) return i18n.t('accessGate.twoFactorTitle');
        return props.local
          ? i18n.t('accessGate.unlockLocalRuntimeTitle')
          : i18n.t('accessGate.unlockRuntimeTitle');
      default:
        return props.local
          ? i18n.t('accessGate.localRuntimeTitle')
          : i18n.t('accessGate.environmentTitle');
    }
  });
  const passwordLabel = () => i18n.t(
    props.secondFactor
      ? props.recoveryCode ? 'accessGate.recoveryLabel' : 'accessGate.authenticatorLabel'
      : 'accessGate.passwordLabel',
  );
  const unlockLabel = () => {
    if (props.unlocking) return i18n.t('accessGate.unlockingAction');
    if (props.retryActive) {
      return i18n.t('accessGate.retryInAction', { duration: props.retryDuration });
    }
    return i18n.t('accessGate.unlockAction');
  };
  const passwordDescribedBy = () => [
    props.secondFactor ? ACCESS_GATE_IDS.description : undefined,
    props.feedback?.message ? ACCESS_GATE_IDS.error : undefined,
  ].filter(Boolean).join(' ') || undefined;
  const feedback = () => (
    <Show when={props.feedback?.message}>
      {(message) => (
        <div id={ACCESS_GATE_IDS.error} role="alert" class="text-xs leading-relaxed text-error">
          {message()}
        </div>
      )}
    </Show>
  );

  return (
    <div class="floe-window-status z-20 pt-16" data-testid="environment-access-gate">
      <div class="absolute end-4 top-4">{props.languageMenu}</div>
      <section
        class="m-auto w-full max-w-[22.5rem] rounded-xl border border-border bg-card p-5 text-start shadow-sm sm:p-6 [overflow-wrap:anywhere]"
        aria-labelledby={ACCESS_GATE_IDS.title}
      >
        <header class="flex items-center gap-3">
          <span aria-hidden="true" class="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-muted text-foreground">
            <Lock class="size-[1.125rem]" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-xs font-medium leading-4 text-muted-foreground">{props.environmentName}</p>
            <div role={busy() ? 'status' : undefined} aria-live="polite" aria-atomic="true">
              <h1 id={ACCESS_GATE_IDS.title} class="mt-0.5 text-lg font-semibold leading-tight tracking-tight">
                {title()}
              </h1>
            </div>
          </div>
          <Show when={busy()}>
            <Loader2 class="size-4 shrink-0 text-muted-foreground motion-safe:animate-spin" aria-hidden="true" />
          </Show>
        </header>

        <Show when={props.phase === 'unlock_required'}>
          <form class="mt-5 grid gap-3" aria-busy={props.unlocking} onSubmit={(event) => void props.onSubmit(event)}>
            <div class="grid gap-1.5">
              <label for={ACCESS_GATE_IDS.passwordInput} class="text-sm font-medium leading-5">
                {passwordLabel()}
              </label>
              <Show when={props.secondFactor}>
                <p id={ACCESS_GATE_IDS.description} class="text-xs leading-relaxed text-muted-foreground">
                  {i18n.t(props.recoveryCode ? 'accessGate.recoveryHelp' : 'accessGate.authenticatorHelp')}
                </p>
              </Show>
              <input
                data-floe-control="input"
                ref={props.inputRef}
                id={ACCESS_GATE_IDS.passwordInput}
                type={props.secondFactor ? 'text' : 'password'}
                inputmode={props.secondFactor ? props.recoveryCode ? 'text' : 'numeric' : undefined}
                autocomplete={props.secondFactor ? 'one-time-code' : 'current-password'}
                value={props.password}
                onInput={(event) => props.onPasswordInput(event.currentTarget.value)}
                disabled={props.pending || props.unlocking}
                aria-describedby={passwordDescribedBy()}
                aria-invalid={props.feedback?.invalidInput ?? false}
                class="h-12 w-full rounded-md border border-foreground/45 bg-background px-3 text-[length:var(--floe-type-control)] text-foreground aria-invalid:border-error disabled:cursor-not-allowed disabled:opacity-60"
              />
              {feedback()}
            </div>
            <Button
              type="submit"
              variant="primary"
              disabled={props.pending || props.unlocking || props.retryActive || !props.password}
              class="min-h-11 w-full whitespace-normal"
            >
              {unlockLabel()}
            </Button>
            <Show when={props.secondFactor}>
              <div class="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5">
                <Button type="button" size="sm" variant="ghost" class="min-h-9 whitespace-normal px-2" onClick={props.onToggleRecovery}>
                  {i18n.t(props.recoveryCode ? 'accessGate.useAuthenticator' : 'accessGate.useRecovery')}
                </Button>
                <Button type="button" size="sm" variant="ghost" class="min-h-9 whitespace-normal px-2" onClick={props.onBackToPassword}>
                  {i18n.t('accessGate.backToPassword')}
                </Button>
              </div>
            </Show>
          </form>
        </Show>

        <Show when={props.phase === 'resuming' || recoveryBlocked()}>
          <div class="mt-4 grid gap-3">
            <Show when={recoveryBlocked()}>
              {feedback()}
            </Show>
            <div class="flex flex-wrap items-center justify-end gap-2">
              <Show when={recoveryBlocked()}>
                <Button
                  type="button"
                  variant="primary"
                  disabled={props.recoveryBusy || props.unlocking}
                  class="min-h-9 whitespace-normal"
                  onClick={() => void props.onRetry()}
                >
                  {i18n.t('accessGate.retryConnectionAction')}
                </Button>
              </Show>
              <Button type="button" variant="ghost" class="min-h-9 whitespace-normal" onClick={props.onReload}>
                {i18n.t('accessGate.reloadPageAction')}
              </Button>
            </div>
          </div>
        </Show>
      </section>
    </div>
  );
}
