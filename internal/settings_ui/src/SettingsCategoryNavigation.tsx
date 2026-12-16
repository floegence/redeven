import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, useContext, type JSX } from 'solid-js';
import { useResizeObserver } from '@floegence/floe-webapp-core';
import { Search, X } from '@floegence/floe-webapp-core/icons';
import { Button, Input, Select, SettingsNavigation } from '@floegence/floe-webapp-core/ui';
import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';
import { settingsNavigationLocale } from './settingsNavigationLocale';
import type { SettingsSection } from './settingsSession';
import { SettingsSearchContext, type SettingsField } from './settingsSearch';

export type CategoryItem = {
  id: SettingsSection;
  label: string;
  icon: (props: { class?: string }) => JSX.Element;
  keywords?: string[];
  ref?: (element: HTMLButtonElement) => void;
};

type NavigationProps = {
  groups: readonly { id: string; label: string; items: readonly CategoryItem[] }[];
  locale: RedevenLocale;
  label: string;
  value: SettingsSection;
  select: (section: SettingsSection) => void;
};

function createNavigation(props: NavigationProps) {
  const search = useContext(SettingsSearchContext);
  const fields = createMemo(() => {
    const copy = settingsNavigationLocale[props.locale];
    const names: Record<SettingsField, string> = { ...copy, mcp: 'MCP' };
    const sections: Partial<Record<SettingsSection, SettingsField[]>> = {
      appearance: ['font', 'theme'], terminal: ['font', 'history'], ai: ['model'], flower_providers: ['provider'], flower_permissions: ['permissions'],
      containers: ['proxy'], extensions: ['plugins', 'skills', 'mcp'],
    };
    return (section: SettingsSection) => (sections[section] ?? []).map(field => ({
      field, label: names[field], aliases: [names[field], field, ...(field === 'provider' ? ['API key', 'OpenAI', 'Anthropic', 'GPT', 'Claude', 'DeepSeek'] : [])],
    }));
  });
  const groups = createMemo(() => props.groups.map(group => ({ ...group, items: group.items.map(item => ({
    ...item, keywords: [...fields()(item.id).flatMap(entry => entry.aliases), ...(item.keywords ?? []), group.label],
  })) })));
  const match = (section: SettingsSection, text: string) => {
    const query = text.trim().toLocaleLowerCase(props.locale);
    if (!query) return;
    return fields()(section).find(entry => entry.aliases.some(alias => alias.toLocaleLowerCase(props.locale).includes(query)));
  };
  const select = (section: SettingsSection, text: string) => {
    const field = section === 'flower_permissions' && text.trim() ? 'permissions' : match(section, text)?.field;
    props.select(section);
    search?.setRequest(field ? { section, field } : undefined);
  };
  return { groups, match, select };
}

function reveal(scroller: HTMLElement, selector: string) {
  const row = scroller.querySelector<HTMLElement>(selector);
  if (!row || !scroller.clientHeight) return;
  const viewport = scroller.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  if (box.top < viewport.top) scroller.scrollTop -= viewport.top - box.top + 8;
  else if (box.bottom > viewport.bottom) scroller.scrollTop += box.bottom - viewport.bottom + 8;
}

export function SettingsCategorySidebar(props: NavigationProps & {
  revision: number;
  clear: string;
  empty: string;
}) {
  const [search, setSearch] = createSignal('');
  const copy = () => settingsNavigationLocale[props.locale];
  const navigation = createNavigation(props);
  const filtered = createMemo(() => {
    const query = search().trim().toLocaleLowerCase(props.locale);
    const matches = (value: string) => value.toLocaleLowerCase(props.locale).includes(query);
    return navigation.groups().map(group => ({ ...group, items: group.items.flatMap(item => {
      if (!matches(item.label) && !item.keywords.some(matches)) return [];
      const field = navigation.match(item.id, query);
      const label = field && !matches(item.label) ? `${item.label} › ${field.label}` : item.label;
      return [{ id: item.id, icon: item.icon, label, attributes: {
        'data-settings-nav-item': item.id, 'aria-label': label, title: label, ref: item.ref,
        class: 'min-w-0 [&>span]:truncate',
      } }];
    }) })).filter(group => group.items.length);
  });
  let searchHost!: HTMLDivElement;
  const layout = () => searchHost.closest('.floe-settings-layout');
  const skip = () => layout()?.querySelector<HTMLElement>('.floe-settings-layout__content [data-settings-content]:not([hidden]):not([inert])')?.focus();
  const clear = () => {
    setSearch('');
    searchHost.querySelector('input')?.focus();
  };
  // A new target always has a visible route back, including same-category links.
  createEffect(on([() => props.revision, () => props.value], () => setSearch('')));
  onMount(() => {
    const nav = searchHost.closest<HTMLElement>('.floe-settings-navigation');
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !search()) return;
      event.preventDefault();
      event.stopPropagation();
      clear();
    };
    nav?.addEventListener('keydown', escape);
    onCleanup(() => nav?.removeEventListener('keydown', escape));
    const scroller = nav?.querySelector<HTMLElement>('.floe-settings-navigation__groups');
    if (!scroller) return;
    const revealCurrent = () => reveal(scroller, '[aria-current="page"]');
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(scroller);
    onCleanup(() => observer.disconnect());
    createEffect(on([filtered, () => props.value, () => props.revision], () => {
      const frame = requestAnimationFrame(revealCurrent);
      onCleanup(() => cancelAnimationFrame(frame));
    }));
  });
  return <SettingsNavigation label={props.label} value={props.value} groups={filtered()}
    onChange={id => {
      const query = search();
      setSearch('');
      navigation.select(id as SettingsSection, query);
      if (query) layout()?.querySelector<HTMLElement>(`[data-settings-nav-item="${id}"]`)?.focus({ preventScroll: true });
    }}
    search={<div ref={searchHost} class="relative">
      <Input type="search" size="sm" value={search()} onInput={event => setSearch(event.currentTarget.value)}
        aria-label={copy().search} placeholder={copy().search} leftIcon={<Search class="h-3.5 w-3.5" />} class="redeven-settings-search text-xs" />
      <Show when={search()}><Button size="icon" variant="ghost" class="redeven-settings-clear" aria-label={props.clear} onClick={clear}><X class="size-3.5" /></Button></Show>
      <Button size="sm" variant="secondary" class="redeven-settings-skip" onClick={skip}>{copy().skip}</Button>
    </div>}
    empty={<p role="status" class="px-3 py-5 text-xs text-muted-foreground">{props.empty}</p>} />;
}

export function SettingsCategoryPicker(props: NavigationProps & { present: boolean; detail: boolean; class: string }) {
  const navigation = createNavigation(props);
  const [open, setOpen] = createSignal(false);
  const [query, setQuery] = createSignal('');
  let control: HTMLButtonElement | HTMLInputElement;
  const [host, setHost] = createSignal<HTMLDivElement>();
  const size = useResizeObserver(() => props.present && host()?.isConnected ? host() : undefined);
  // IMPORTANT: A retained picker loses popup authority when its container hides.
  const visible = () => props.present && (size()?.width ?? 0) > 0;
  const presentedOpen = createMemo(() => visible() && open());
  createEffect(() => { if (!visible()) setOpen(false); });
  createEffect(() => {
    if (!presentedOpen() || query()) return;
    const frame = requestAnimationFrame(() => {
      const list = document.getElementById(control.getAttribute('aria-controls') ?? '');
      const selected = list?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!list || !selected) return;
      // The popup may still be scaling during entry. Use layout pixels.
      list.scrollTop = selected.offsetTop - list.offsetTop - (list.clientHeight - selected.offsetHeight) / 2;
    });
    onCleanup(() => cancelAnimationFrame(frame));
  });
  const copy = () => settingsNavigationLocale[props.locale];
  const options = createMemo(() => navigation.groups().flatMap(group => group.items.map(item => ({
    value: item.id, label: item.label, group: group.id, groupLabel: group.label, keywords: item.keywords,
    description: props.detail && props.value === item.id ? copy().returnToList : undefined,
  }))));
  return <div ref={setHost} class={props.class}>
    <Select ref={element => { control = element; }} open={presentedOpen()} onOpenChange={next => {
      if (next) setQuery('');
      setOpen(next && visible());
    }}
      value={props.value} options={options()} ariaLabel={props.label} class="w-full"
      search={{ label: copy().search, placeholder: copy().search }} onQueryChange={setQuery}
      renderOption={option => <span>{option.label}<Show when={navigation.match(option.value as SettingsSection, query())?.label ?? option.description}>{hint =>
        <span class="block text-xs text-muted-foreground" aria-hidden="true">{hint()}</span>}
      </Show></span>}
      onOptionSelect={option => { if (visible()) navigation.select(option.value as SettingsSection, query()); }} />
  </div>;
}
