import { createSignal, For, onCleanup, Show } from 'solid-js';
import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { projectExecution } from '../i18n/locales/projectExecution';
import { ProjectSelect } from './ProjectChrome';
import { RoleMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import { catalog, projectWorkerName, workerDetail, type Choice, type RoleExtensions } from './ProjectRoleExtensions';

type Preference = { mode: 'auto' | 'prefer' | 'fixed'; worker?: string };
export type ExecutionPolicy = {default: Preference; roles: Record<string,Preference>; concurrent: number; per_day: number};
const defaults: ExecutionPolicy = {default:{mode:'auto'}, roles:{}, concurrent:8, per_day:0};

export function ProjectExecution(props: {
  project: string; current?: ExecutionPolicy; roles: (ProjectRoleIdentity & RoleExtensions)[];
  busy:boolean; writable:boolean; save:(policy: ExecutionPolicy)=>Promise<boolean>;
}) {
  const i18n=useI18n();
  const labels=()=>projectExecution[i18n.locale()];
  const name=useProjectRoleName();
  const [draft,edit]=createSignal<ExecutionPolicy>();
  const [workers,setWorkers]=createSignal<Choice[]>();
  const [failed,setFailed]=createSignal(false);
  const policy=()=>draft() ?? props.current ?? defaults;
  const lifetime=new AbortController();
  onCleanup(()=>lifetime.abort());
  const load=()=>{
    setFailed(false);
    void catalog('worker_agents',props.project,lifetime.signal).then(setWorkers).catch(()=>setFailed(true));
  };
  if (props.writable) load();
  const enabled=()=>props.roles.filter(role=>!role.disabled);
  function select(role?:ProjectRoleIdentity & RoleExtensions) {
    const value=()=>role ? policy().roles?.[role.id] : policy().default;
    const options=()=>{
      const options: {value:string;label:string;description?:string}[]=[{value:'auto',label:labels().auto}];
      if(role) options.unshift({value:'inherit',label:labels().inherit});
      for(const id of ['codex','opencode','pi']) {
        const profile=workers()?.find(row=>row.id===id);
        if(role && !role.worker_agents?.includes(id) && value()?.worker!==id) continue;
        for(const mode of ['prefer','fixed'] as const) {
          const detail=profile && workerDetail(profile);
          options.push({value:`${mode}:${id}`,label:`${labels()[mode]} · ${projectWorkerName(id)}`,description:profile?.available && profile.task_mode==='development' ? profile.version : i18n.t(detail ?? 'projectRole.unavailable')});
        }
      }
      return options;
    };
    const key=()=>{const current=value();return current?.worker ? `${current.mode}:${current.worker}` : current?.mode ?? 'inherit';};
    return <ProjectSelect ariaLabel={role ? name(role) : labels().title} options={options()} value={key()} disabled={!props.writable || props.busy} onChange={next=>{
      const [mode,worker]=next.split(':');
      const preference:Preference={mode:mode as Preference['mode'],worker};
      const current=policy();
      if(!role) {edit({...current,default:preference});return;}
      const roles={...current.roles};
      if(mode==='inherit') delete roles[role.id]; else roles[role.id]=preference;
      edit({...current,roles});
    }}/>;
  }
  return <form class="pr-policy" onSubmit={event=>{
    event.preventDefault();
    if(!draft() || props.busy || !props.writable) return;
    const roles=Object.fromEntries(Object.entries(policy().roles??{}).filter(([id])=>enabled().some(role=>role.id===id)));
    void props.save({...policy(),roles:policy().default.mode==='fixed'?{}:roles}).then(saved=>{if(saved) edit();});
  }}>
    <div><h2 class="font-medium">{labels().title}</h2>{select()}</div>
    <p>{labels().policy} {i18n.t('projectReview.cliIdentity')}</p>
    <Show when={failed()}><Button type="button" size="sm" variant="outline" onClick={load}>{i18n.t('common.actions.retry')}</Button></Show>
    <Show when={policy().default.mode!=='fixed'}>
      <For each={enabled()}>{role=><div><span><RoleMark avatar={role.avatar} manager={role.manager}/><span class="truncate">{name(role)}</span></span>{select(role)}</div>}</For>
    </Show>
    <label>{labels().concurrent}<Input required type="number" min={1} max={8} disabled={!props.writable || props.busy} value={policy().concurrent} onInput={event=>edit({...policy(),concurrent:event.currentTarget.valueAsNumber})}/></label>
    <label>{labels().starts}<Input required type="number" min={0} max={10000} disabled={!props.writable || props.busy} value={policy().per_day} onInput={event=>edit({...policy(),per_day:event.currentTarget.valueAsNumber})}/></label>
    <Show when={draft() && props.writable}><footer><Button type="button" size="sm" variant="ghost" disabled={props.busy} onClick={()=>edit()}>{i18n.t('common.actions.cancel')}</Button><Button size="sm" type="submit" loading={props.busy}>{i18n.t('common.actions.save')}</Button></footer></Show>
  </form>;
}
