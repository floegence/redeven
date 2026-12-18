import { createMemo, createSignal, For, Show } from 'solid-js';
import { ArchiveIcon, ChevronRight, Refresh, Search } from '@floegence/floe-webapp-core/icons';
import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { ProjectEmpty, type Project } from './ProjectChrome';

export function ProjectArchive(props: {
  open: boolean;
  projects: Project[];
  writable: boolean;
  busy: boolean;
  failed?: 'projects.failed' | 'projects.writeFailed';
  close: () => void;
  preview: (project: Project) => void;
  restore: (project: Project) => Promise<boolean>;
  refresh: () => void;
}) {
  const i18n = useI18n();
  const [search, setSearch] = createSignal('');
  const [restoring, setRestoring] = createSignal('');
  const matches = createMemo(() => {
    const query = search().trim().toLocaleLowerCase();
    return props.projects.filter(row => !query || [row.name, row.description].some(value => value?.toLocaleLowerCase().includes(query)));
  });
  async function restore(row: Project) {
    if (props.busy || !props.writable) return;
    setRestoring(row.id);
    try { await props.restore(row); } finally { setRestoring(''); }
  }
  return <Dialog open={props.open} onOpenChange={open => { if (!open && !props.busy) props.close(); }}
    onPresenceChange={present => { if (!present) setSearch(''); }}
    title={i18n.t('projectArchive.title')} closeLabel={i18n.t('common.actions.close')} class="max-w-lg">
    <div class="pr-archive-browser" aria-busy={props.busy}>
      <Show when={props.failed}>{message => <div role="alert" class="flex items-center gap-2 text-xs text-destructive">
        {i18n.t(message())}
        <Button size="sm" variant="outline" onClick={props.refresh}><Refresh size={14}/>{i18n.t('common.actions.refresh')}</Button>
      </div>}</Show>
      <Show when={props.projects.length} fallback={<ProjectEmpty title={i18n.t('projectArchive.empty')} icon={<ArchiveIcon size={24} />} />}>
        <Input leftIcon={<Search size={15} />} data-floe-autofocus size="sm" aria-label={i18n.t('projectArchive.search')} placeholder={i18n.t('projectArchive.search')}
          value={search()} onInput={event => setSearch(event.currentTarget.value)} />
        <ul class="pr-archive-list">
          <For each={matches()} fallback={<li role="status" class="py-10 text-center text-sm text-muted-foreground">{i18n.t('floeControls.noResults')}</li>}>{row => <li>
            <button type="button" class="pr-archive-preview" disabled={props.busy} onClick={() => props.preview(row)}>
              <ArchiveIcon size={16} />
              <span class="grid min-w-0 gap-0.5"><strong dir="auto" class="truncate font-medium" title={row.name}>{row.name}</strong>
                <Show when={row.description}><small dir="auto" class="truncate text-xs text-muted-foreground">{row.description}</small></Show>
              </span>
              <ChevronRight size={14} />
            </button>
            <Show when={props.writable}><Button size="sm" variant="outline" disabled={props.busy} loading={restoring() === row.id}
              aria-label={i18n.t('projects.restore') + ' · ' + row.name} onClick={() => void restore(row)}>{i18n.t('projects.restore')}</Button></Show>
          </li>}</For>
        </ul>
      </Show>
    </div>
  </Dialog>;
}
