import { createMemo, createSignal, For, Show } from 'solid-js';
import { Activity } from 'lucide-solid';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { runText } from '../i18n/locales/projectRuns';
import { ProjectSelect } from './ProjectChrome';
import type { WorkItem } from './ProjectDeliveryDialog';
import { RoleMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';

export function ProjectWorkList(props: {
  items: WorkItem[];
  team: ProjectRoleIdentity[];
  repositories: {id:string;name:string}[];
  loading: boolean;
  failed: boolean;
  state: (item: WorkItem) => string;
  statusKey: (state: string) => EnvAppTranslationKey;
  label: (item: WorkItem) => string;
  open: (item: WorkItem) => void;
  inspect: (item: WorkItem) => void;
}) {
  const i18n = useI18n();
  const displayName = useProjectRoleName();
  const [role, setRole] = createSignal('');
  const [status, setStatus] = createSignal<EnvAppTranslationKey>();
  const roles = createMemo(() => new Map(props.team.map(member => [member.id,member])));
  const category = (item: WorkItem) => props.statusKey(props.state(item));
  const statuses = createMemo(() => {
    const keys = new Set(props.items.map(category));
    const selected = status();
    if (selected) keys.add(selected);
    return Array.from(keys);
  });
  const filtered = createMemo(() => props.items.filter(item => (!role() || item.role_id === role()) && (!status() || category(item) === status())));
  return <section class="pr-inventory pr-enter">
    <header><h1>{i18n.t('projectWork.title')}</h1></header>
    <div class="pr-work-filters">
      <ProjectSelect ariaLabel={i18n.t('projectWork.roles')} value={role()} onChange={setRole}
        options={[{value:'',label:i18n.t('projectWork.roles')},...props.team.map(member => ({value:member.id,label:displayName(member)}))]} />
      <ProjectSelect ariaLabel={i18n.t('projectWork.statuses')} value={status() ?? ''} onChange={value => setStatus(statuses().find(key => key === value))}
        options={[{value:'',label:i18n.t('projectWork.statuses')},...statuses().map(key => ({value:key,label:i18n.t(key)}))]} />
    </div>
    <Show when={props.failed}><p role="alert" class="pr-tree-note">{i18n.t('projects.workFailed')}</p></Show>
    <For each={filtered()} fallback={<Show when={!props.failed}><p role="status" class="pr-tree-note">{i18n.t(props.loading ? 'projects.loadingWork' : props.items.length ? 'floeControls.noResults' : 'projectWork.empty')}</p></Show>}>
      {item => {
        const member = () => roles().get(item.role_id);
        const repository = () => props.repositories.find(repo => repo.id === item.repository_id);
        return <div class="pr-work-record">
          <button type="button" class="pr-overview-work" title={item.goal} onClick={() => props.open(item)}>
            <RoleMark avatar={member()?.avatar} manager={member()?.manager}/>
            <span><bdi>{item.goal}</bdi><small>{[displayName(member()),repository()?.name].filter(Boolean).join(' · ')}</small></span>
            <span class="pr-status" data-state={props.state(item)}>{props.label(item)}</span>
          </button>
          <Show when={item.last_run_id}><button class="pr-icon" type="button" aria-label={runText[i18n.locale()].title + ': ' + item.goal} title={runText[i18n.locale()].title} onClick={() => props.inspect(item)}><Activity size={15}/></button></Show>
        </div>;
      }}
    </For>
  </section>;
}
