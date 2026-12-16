import { For, Show, createMemo, createSignal, createUniqueId, type JSX } from 'solid-js';
import { Dropdown, FeedbackIndicator, type DropdownItem, type FeedbackIndicatorEntry } from '@floegence/floe-webapp-core/ui';
import { ChevronRight, MoreHorizontal, Refresh } from '@floegence/floe-webapp-core/icons';
import { useFlowerExtensions } from './context';

export function FieldLabel(props: { children: JSX.Element; hint?: string }) {
  return <div class="flower-extension-label">{props.children}<Show when={props.hint}><span>{props.hint}</span></Show></div>;
}
export function SettingsSection(props: { title: string; filters?: JSX.Element; error?: string | null; feedback?: readonly FeedbackIndicatorEntry[]; actions?: JSX.Element; children: JSX.Element }) {
  const { i18n } = useFlowerExtensions();
  let section: HTMLElement | undefined;
  return <section ref={section} class="flower-extension-section" aria-label={props.title} tabIndex={-1}>
    <div class="flower-extension-toolbar">{props.filters}<div class="flower-extension-actions">{props.actions}<FeedbackIndicator class="flower-extension-feedback" label={props.title} closeLabel={i18n.t('common.actions.close')} entries={props.feedback ?? []} restoreFocus={() => section} /></div></div>
    <Show when={props.error}><p role="alert" class="flower-extension-error">{props.error}</p></Show>
    {props.children}
  </section>;
}
export function SettingsPill(props: { tone?: string; children: string }) {
  return <span class="flower-extension-status" data-tone={props.tone} title={props.children}><span>{props.children}</span></span>;
}
export function SettingsList<T>(props: {
  items: readonly T[];
  groupBy: (item: T) => string;
  groupLabel: (key: string) => string;
  children: (item: T) => JSX.Element;
}) {
  // Keep the catalog's ordering and key by scope so filtering preserves open rows.
  const groups = createMemo(() => {
    const result = new Map<string, T[]>();
    for (const item of props.items) {
      const key = props.groupBy(item);
      const group = result.get(key);
      if (group) group.push(item);
      else result.set(key, [item]);
    }
    return result;
  });
  return <For each={[...groups().keys()]}>{key => {
    const id = createUniqueId();
    const items = () => groups().get(key);
    return <section class="flower-extension-group" aria-labelledby={id}>
      <h2 id={id}><span>{props.groupLabel(key)}</span><span class="flower-extension-group-count">{items()?.length}</span></h2>
      <div class="flower-extension-list"><For each={items()}>{props.children}</For></div>
    </section>;
  }}</For>;
}
export function SettingRow(props: { title: string; description: string; fullDescription?: string; icon: JSX.Element; metadata: JSX.Element; control: JSX.Element; children: JSX.Element }) {
  const { i18n } = useFlowerExtensions();
  const [expanded, setExpanded] = createSignal(false);
  const id = createUniqueId();
  return <article class="flower-extension-row" data-expanded={expanded()}>
    <div class="flower-extension-row-main">
      <div class="flower-extension-identity">
        {props.icon}
        <div class="flower-extension-identity-copy">
          <h3 aria-label={props.title}><button type="button" class="flower-extension-disclosure" aria-label={i18n.t('details', { name: props.title })}
            title={props.title} aria-expanded={expanded()} aria-controls={id} onClick={() => setExpanded(value => !value)}>
            <span>{props.title}</span><ChevronRight aria-hidden="true" class="size-3.5" />
          </button></h3>
          <p title={props.description}>{props.description}</p>
        </div>
      </div>
      <div class="flower-extension-meta">{props.metadata}</div>
      <div class="flower-extension-row-control">{props.control}</div>
    </div>
    <div id={id} class="flower-extension-row-detail" hidden={!expanded()}>
      <Show when={expanded()}>
        <Show when={props.fullDescription}><p class="flower-extension-full-description">{props.fullDescription}</p></Show>
        {props.children}
      </Show>
    </div>
  </article>;
}
export function RowMenu(props: { name: string; busy?: boolean; items: DropdownItem[]; onSelect: (id: string) => void }) {
  const { i18n } = useFlowerExtensions();
  return <Show when={props.items.length}><span class="flower-extension-menu-slot" aria-busy={props.busy || undefined}>
    <Dropdown align="end" triggerAriaLabel={i18n.t('actions', { name: props.name })}
      triggerClass="flower-extension-menu-button" trigger={<Show when={props.busy} fallback={<MoreHorizontal class="h-4 w-4" />}><Refresh class="h-4 w-4 animate-spin" /></Show>}
      items={props.items} disabled={props.busy} onSelect={props.onSelect} />
  </span></Show>;
}
