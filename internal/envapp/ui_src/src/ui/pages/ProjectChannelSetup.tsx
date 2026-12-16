import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { ChevronLeft, ExternalLink, Upload } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { channelGuides } from '../i18n/locales/channelGuides';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectSelect } from './ProjectChrome';
import { type ProjectRoleIdentity, useProjectRoleName } from './ProjectIdentity';

type Platform = 'github' | 'feishu';
type Account = {id:string; platform:Platform; label:string; app:boolean};
export type ChannelSettings = {
  id:string; revision:number; target:string; role_id:string; senders:string[];
  account?:string; label?:string; checked?:number; fault?:string; mention?:string;
};

export function ChannelSetup(props:{project:string; team:ProjectRoleIdentity[]; platform:Platform; draft?:ChannelSettings; remotes?:{url:string}[]; saved:()=>void; back:()=>void}) {
  const i18n = useI18n();
  const displayName = useProjectRoleName();
  const github = props.platform==='github';
  const guide = () => channelGuides[i18n.locale()];
  const draft = props.draft && {...props.draft, senders:[...(props.draft.senders ?? [])]};
  const repositories = github && !draft ? [...new Set((props.remotes ?? []).flatMap(remote => {
    const name = remote.url.match(/^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/?$/i)?.[1];
    return name ? [name.replace(/\.git$/i,'')] : [];
  }))] : [];
  const endpoint = `/_redeven_proxy/api/projects/${props.project}/channels`;
  const headers = {'X-Redeven-Project-ID':props.project};
  const abort = new AbortController();
  const [accounts,setAccounts] = createSignal<Account[]>([]);
  const [account,setAccount] = createSignal(draft?.account || (github ? 'token' : 'app'));
  const [role,setRole] = createSignal(draft?.role_id ?? props.team.find(member=>member.manager && !member.disabled)?.id ?? '');
  const [target,setTarget] = createSignal(draft?.target ?? (repositories.length===1 ? repositories[0] : ''));
  const [senders,setSenders] = createSignal(draft?.senders?.join(', ') ?? '');
  const [mention,setMention] = createSignal(draft?.mention ?? 'redeven');
  const [app,setApp] = createSignal('');
  const [secret,setSecret] = createSignal('');
  const [fileName,setFileName] = createSignal('');
  const [error,setError] = createSignal('');
  const [pending,setPending] = createSignal(false);
  const reuse = () => account()!=='app' && account()!=='token';
  const appMode = () => account()==='app' || reuse() && (!github || !!accounts().find(row=>row.id===account())?.app);
  const destination = () => github ? target().trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'').replace(/\.git$/i,'') : target().trim();
  const allowed = () => senders().split(/[,，\n]/).map(name=>name.trim().replace(/^@/,'')).filter(Boolean);
  const valid = () => !pending() && !!destination() && props.team.some(member=>member.id===role() && !member.disabled) &&
    (reuse() ? accounts().some(row=>row.id===account()) : !!secret().trim() && (!appMode() || !!app().trim())) && (allowed().length>0 || github && !appMode());
  const newToken = () => {
    const query = new URLSearchParams({name:'Redeven',issues:'write'});
    if (/^[\w-]+\/[\w.-]+$/.test(destination())) query.set('target_name',destination().split('/')[0]);
    return `https://github.com/settings/personal-access-tokens/new?${query}`;
  };
  const layer = ENV_APP_FLOATING_LAYER.productModal+1;
  let fileRevision = 0;
  function selectAccount(value:string) {
    fileRevision++; setAccount(value);setApp('');setSecret('');setFileName('');setError('');
  }
  onCleanup(()=>{abort.abort();fileRevision++;setSecret('');});
  onMount(async()=>{
    try {
      const list=await fetchSessionJSON<Account[]>(endpoint,{method:'POST',headers,signal:abort.signal,body:JSON.stringify({action:'accounts'})});
      if (!abort.signal.aborted) setAccounts(list.filter(row=>row.platform===props.platform));
    } catch { if (!abort.signal.aborted) setError(i18n.t('projects.failed')); }
  });
  async function readFile(file?:File) {
    const current = ++fileRevision;
    setSecret('');setFileName('');setError('');
    if (!file) return;
    try {
      if (file.size>32768) throw new Error();
      const pem=await file.text();
      if (current!==fileRevision) return;
      if (!pem.includes('PRIVATE KEY-----')) throw new Error();
      setSecret(pem);setFileName(file.name);
    } catch {if (current===fileRevision) setError(i18n.t('projectAccess.badKey'));}
  }
  async function submit() {
    if (!valid()) return;
    setPending(true);setError('');
    try {
      const setup={platform:props.platform,role_id:role(),target:destination(),senders:allowed(),
        ...(github && !appMode() ? {mention:mention().trim().replace(/^@/,'')} : {}),
        ...(reuse() ? {account:account()} : {app_id:app().trim(),secret:secret()})};
      await fetchSessionJSON(endpoint,{method:'POST',headers,signal:abort.signal,body:JSON.stringify({action:'connect',channel_id:draft?.id,revision:draft?.revision,setup})});
      if (!abort.signal.aborted) props.saved();
    } catch (reason) {
      if (abort.signal.aborted) return;
      const {code,status}=reason as {code:string;status:number};
      setError(i18n.t(code==='account' ? 'projectAccess.identity' : code==='sender' ? 'channelSetup.senderError' : code==='target' || code==='invalid' ? 'channelSetup.targetError' : status===409 ? 'channelSetup.conflict' : 'projects.writeFailed'));
    } finally { if (!abort.signal.aborted) setPending(false); }
  }
  return <form autocomplete="off" onSubmit={event=>{event.preventDefault();void submit();}}>
    <fieldset class="pr-brief pr-access pr-channel-setup" disabled={pending()}>
      <div class="pr-channel-top"><Button type="button" size="sm" variant="ghost" aria-label={i18n.t('common.actions.back')} onClick={props.back}><ChevronLeft size={15}/></Button>
        <strong>{i18n.t(github ? 'webServices.sources.githubName' : 'projectChannels.feishu')}</strong><small>{i18n.t(github?'channelSetup.comments':'channelSetup.group')}</small></div>
      <label>{i18n.t(github?'projects.repositoryContext':'channelSetup.groupName')}<Input size="sm" data-floe-autofocus required value={target()} placeholder={github ? i18n.t('channelSetup.coordinate') : undefined} onInput={event=>setTarget(event.currentTarget.value)}/></label>
      <Show when={repositories.length>1}><div class="pr-channel-options">
        <For each={repositories}>{name => <button type="button" aria-pressed={name===destination()} onClick={()=>{setTarget(name);setError('');}}>{name}</button>}</For>
      </div></Show>
      <div class="pr-access-auth">{i18n.t('channelSetup.account')}
        <ProjectSelect ariaLabel={i18n.t('channelSetup.account')} zIndex={layer} value={account()} onChange={selectAccount} options={[
          ...accounts().map(row=>({value:row.id,label:row.label,description:row.id.slice(0,8)})),
          ...(github ? [{value:'token',label:i18n.t('channelSetup.token')}] : []),{value:'app',label:github ? 'GitHub App' : i18n.t('channelSetup.feishuApp')},
        ]}/>
      </div>
      <Show when={!reuse()}>
        <div class="pr-channel-auth">
          <small>{guide()[!github ? 'feishu' : appMode() ? 'app' : 'token']}</small>
          <a class="pr-access-help" target="_blank" rel="noreferrer" href={!github ? 'https://open.feishu.cn/app' : appMode() ? 'https://github.com/settings/apps' : newToken()}>{i18n.t('projectAccess.help')}<ExternalLink size={12}/></a>
          <Show when={appMode()}><label>{i18n.t('channelSetup.appId')}<Input size="sm" required value={app()} onInput={event=>setApp(event.currentTarget.value)}/></label></Show>
          <Show when={appMode() && github} fallback={<label>{i18n.t(github ? 'channelSetup.token' : 'channelSetup.appSecret')}<Input size="sm" type="password" required autocomplete="new-password" value={secret()} onInput={event=>setSecret(event.currentTarget.value)}/></label>}>
            <label class="pr-access-file"><Upload size={14}/>{fileName() || i18n.t('projectAccess.privateKey')}<input type="file" accept=".pem" aria-label={i18n.t('projectAccess.privateKey')} onChange={event=>void readFile(event.currentTarget.files?.[0])}/></label>
          </Show>
        </div>
      </Show>
      <div class="pr-brief-selects">
        <div class="pr-access-auth"><label>{i18n.t('projectChannels.senders')}<Input size="sm" value={senders()} required={!github || appMode()} onInput={event=>setSenders(event.currentTarget.value)}/></label>
          <small>{guide()[!github?'member':appMode()?'login':'self']}</small></div>
        <div class="pr-access-auth">{i18n.t('projects.roles')}<ProjectSelect ariaLabel={i18n.t('projects.roles')} zIndex={layer} value={role()} options={props.team.map(member=>({value:member.id,label:displayName(member),disabled:member.disabled}))} onChange={setRole}/></div>
      </div>
      <Show when={github && !appMode()}><label>{i18n.t('channelSetup.mention')}<Input size="sm" required value={mention()} onInput={event=>setMention(event.currentTarget.value)}/></label></Show>
      <Show when={draft?.account}><small>{i18n.t('projectChannels.rebind')}</small></Show>
      <Show when={error()}><p role="alert" class="text-destructive">{error()}</p></Show>
      <div class="pr-channel-footer"><small>{i18n.t('projectAccess.note')}</small><Button size="sm" type="submit" loading={pending()} disabled={!valid()}>{i18n.t('projectAccess.connect')}</Button></div>
    </fieldset>
  </form>;
}
