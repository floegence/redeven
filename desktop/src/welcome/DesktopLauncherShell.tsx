import { Show, type JSX } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { TopBar } from '@floegence/floe-webapp-core/layout';

export type DesktopLauncherShellProps = Readonly<{
  mainContentId: string;
  skipLinkLabel: string;
  topBarLabel: string;
  logo: JSX.Element;
  trailingActions?: JSX.Element;
  topBarCornerActions?: JSX.Element;
  children: JSX.Element;
}>;

function focusMainContent(mainContentId: string): void {
  if (typeof document === 'undefined') {
    return;
  }
  const main = document.getElementById(mainContentId);
  if (!main || !(main instanceof HTMLElement)) {
    return;
  }
  try {
    main.focus();
  } catch {
    // Ignore focus failures so the skip link still behaves like a normal anchor.
  }
}

export function DesktopLauncherShell(props: DesktopLauncherShellProps) {
  return (
    <div
      data-redeven-desktop-launcher-shell=""
      class={cn(
        'h-screen h-[100dvh] w-full flex flex-col overflow-hidden',
        'bg-background text-foreground overscroll-none',
      )}
    >
      <a
        href={`#${props.mainContentId}`}
        class={cn(
          'fixed left-3 top-3 z-[120] rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground shadow-md',
          'transition-transform duration-150 motion-reduce:transition-none',
          '-translate-y-[200%] focus:translate-y-0'
        )}
        onClick={() => focusMainContent(props.mainContentId)}
      >
        {props.skipLinkLabel}
      </a>

      <div class="relative shrink-0">
        <TopBar
          class="redeven-launcher-header"
          ariaLabel={props.topBarLabel}
          logo={props.logo}
          actions={props.trailingActions}
        />
        <Show when={props.topBarCornerActions}>
          <div
            class="redeven-desktop-titlebar-corner-actions"
            data-redeven-desktop-titlebar-no-drag="true"
          >
            {props.topBarCornerActions}
          </div>
        </Show>
      </div>

      <div class="relative min-h-0 min-w-0 flex-1 overflow-hidden">{props.children}</div>
    </div>
  );
}
