import { Show, Suspense, lazy, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { Download, Refresh, X } from '@floegence/floe-webapp-core/icons';
import { TopBarIconButton } from '@floegence/floe-webapp-core/layout';
import { createFloatingPresence } from '@floegence/floe-webapp-core/ui';
import { DESKTOP_WINDOW_CHROME_DRAG_ROOT_SELECTORS } from '../../../../../../desktop/src/shared/windowChromeContract';

import { useI18n } from '../i18n';
import { retainTitlebarPointerInput } from '../services/titlebarPointerInput';
import { useDownloadManager } from './DownloadContext';
const DownloadTaskPanel = lazy(() => import('./DownloadTaskPanel').then(module => ({ default: module.DownloadTaskPanel })));

export function DownloadTaskButton(props: { tooltip?: string | false }) {
  const i18n = useI18n();
  const manager = useDownloadManager();
  const [open, setOpen] = createSignal(false);
  let rootEl: HTMLDivElement | undefined;
  let panelEl: HTMLDivElement | undefined;
  // floe's floating-presence contract owns the panel's enter and exit motion, so
  // the layer outlives `open()` long enough for the exit transition to paint.
  const presence = createFloatingPresence({ open, element: () => panelEl });

  const failedCount = createMemo(() => manager.tasks().filter((task) => task.status === 'failed').length);
  const activeCount = () => manager.activeCount();
  const badgeLabel = createMemo(() => activeCount() > 0 ? String(activeCount()) : failedCount() > 0 ? '!' : '');

  createEffect(() => {
    if (!open()) return;
    const titlebar = rootEl?.closest(DESKTOP_WINDOW_CHROME_DRAG_ROOT_SELECTORS.join(','));
    if (titlebar) retainTitlebarPointerInput(titlebar);

    const closeOnPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && rootEl?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('pointerdown', closeOnPointerDown, true);
    window.addEventListener('keydown', closeOnEscape, true);
    onCleanup(() => {
      window.removeEventListener('pointerdown', closeOnPointerDown, true);
      window.removeEventListener('keydown', closeOnEscape, true);
    });
  });

  return (
    <div ref={(el) => { rootEl = el; }} class="relative">
      <TopBarIconButton
        class="relative aria-expanded:bg-accent aria-expanded:text-foreground"
        label={i18n.t('uiCopy.downloads.title')}
        tooltip={props.tooltip}
        aria-expanded={open()}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
      >
        <Show when={activeCount() > 0} fallback={failedCount() > 0 ? <X class="size-4" /> : <Download class="size-4" />}>
          <Refresh class="size-4 motion-safe:animate-spin" />
        </Show>
        <Show when={badgeLabel()}>
          <span class={`absolute -right-1 top-0 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-4 ${
            failedCount() > 0 && activeCount() === 0
              ? 'bg-destructive text-error-foreground'
              : 'bg-primary text-primary-foreground'
          }`}>
            {badgeLabel()}
          </span>
        </Show>
      </TopBarIconButton>

      <Show when={presence.mounted()}>
        <div
          ref={(el) => { panelEl = el; }}
          data-floating-presence={presence.state()}
          class="floe-floating-presence floe-floating-menu absolute right-0 top-[calc(100%+0.5rem)] z-[80] max-sm:fixed max-sm:left-2 max-sm:right-2 max-sm:top-12"
        >
          <Suspense fallback={<div role="status" class="p-3 text-sm text-muted-foreground">{i18n.t('floeControls.loading')}</div>}><DownloadTaskPanel manager={manager} /></Suspense>
        </div>
      </Show>
    </div>
  );
}
