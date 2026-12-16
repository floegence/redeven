import { createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { useNotification } from '@floegence/floe-webapp-core';
import { Button, Input, Textarea } from '@floegence/floe-webapp-core/ui';
import { Check, CheckCircle, ExternalLink, Refresh, Shield, Trash, Upload } from '@floegence/floe-webapp-core/icons';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectSelect } from './ProjectChrome';
import { LocalSourcePicker, type CloudResource } from './ProjectSources';
import { cloudProviders, databases, parseDatabaseURI, parseSSHConfig, type AccessKind, type Driver, type SSHHost } from './projectAccess';

const reasons = ['invalid','identity','offline','certificate','badKey','duplicate','shared','vault','sqliteFile','unknown'] as const;
const providers = Object.keys(cloudProviders) as (keyof typeof cloudProviders)[];

export function ProjectConnectionDialog(props: {
  kind: AccessKind; project: string; revision: number; resource?: CloudResource;
  close: () => void; refresh: () => void;
}) {
  const i18n = useI18n();
  const notify = useNotification();
  const formID = createUniqueId();
  const account = props.kind === 'account';
  const ssh = props.kind === 'ssh';
  const database = props.kind === 'database';
  const resource = props.resource;
  const [driver,setDriver] = createSignal<Driver>(account ? 'aws' : ssh ? 'ssh' : 'postgres');
  const provider = () => driver() as keyof typeof cloudProviders;
  const providerName = (value:keyof typeof cloudProviders) => value==='aliyun'||value==='tencent' ? i18n.t(`projectAccess.${value}`) : cloudProviders[value][0];
  const idLabel = () => driver()==='azure' ? i18n.t('projectAccess.client') : driver()==='tencent' ? 'SecretId' : driver()==='aliyun' ? 'AccessKey ID' : 'Access key ID';
  const secretLabel = () => driver()==='azure' ? i18n.t('projectAccess.clientSecret') : driver()==='tencent' ? 'SecretKey' : driver()==='aliyun' ? 'AccessKey Secret' : driver()==='cloudflare' ? 'API Token' : 'Secret access key';
  const [name,setName] = createSignal('');
  const [host,setHost] = createSignal('');
  const [port,setPort] = createSignal(ssh ? '22' : '5432');
  const [user,setUser] = createSignal('');
  const [db,setDB] = createSignal('');
  const [tenant,setTenant] = createSignal('');
  const [subscription,setSubscription] = createSignal('');
  const [secret,setSecret] = createSignal('');
  const [token,setToken] = createSignal('');
  const [key,setKey] = createSignal(false);
  const [plain,setPlain] = createSignal(false);
  const [fingerprint,setFingerprint] = createSignal('');
  const [entries,setEntries] = createSignal<SSHHost[]>([]);
  const [alias,setAlias] = createSignal('');
  const [fileName,setFileName] = createSignal('');
  const [failure,setFailure] = createSignal<EnvAppTranslationKey>();
  const [pending,setPending] = createSignal(false);
  const [reading,setReading] = createSignal(false);
  const [deleting,setDeleting] = createSignal(false);
  const [verified,setVerified] = createSignal(false);
  const [importing,setImporting] = createSignal(false);
  const [paste,setPaste] = createSignal('');
  const local = () => database && ['127.0.0.1','::1'].includes(host().trim());
  const sqlite = () => driver() === 'sqlite';
  const suggested = () => sqlite() ? db().trim().split(/[/\\]/).at(-1) || '' : account ? providerName(provider()) : alias() || host().trim();
  const privateFile = () => driver() === 'google' || ssh && key();
  const needUser = () => !['redis','cloudflare','google'].includes(driver());
  const valid = () => sqlite() ? !!db().trim() && !!suggested() : !!(name().trim() || suggested()) && !!secret() && (!needUser() || !!user().trim()) && (account || !!host().trim() && /^\d+$/.test(port()) && Number(port())>0 && Number(port())<=65535) && (driver() !== 'azure' || !!tenant().trim() && !!subscription().trim());
  const busy = () => reading() || pending();
  const title = () => resource?.name ?? i18n.t(`projectAccess.${props.kind}`);
  let requestID = crypto.randomUUID();
  let controller: AbortController | undefined;
  let mounted = true;
  onCleanup(() => {mounted = false; controller?.abort();});

  function changed() {
    setFailure(); setFingerprint(''); setVerified(false); requestID = crypto.randomUUID();
  }
  function clearAuth() {
    changed(); setSecret(''); setToken(''); setFileName(''); setPaste('');
  }
  function chooseDriver(value: Driver) {
    if (busy() || value === driver()) return;
    clearAuth(); setDriver(value); setImporting(false); setHost(''); setUser(''); setDB(''); setTenant(''); setSubscription(''); setPlain(false);
    if (database) setPort(String(databases[value as keyof typeof databases][1]));
  }
  function selectHost(entry: SSHHost) {
    clearAuth(); setHost(entry.host); setUser(entry.user); setPort(String(entry.port)); setAlias(entry.alias); setKey(!!entry.identity);
  }
  function importText(text: string) {
    if (ssh) {
      const hosts = parseSSHConfig(text);
      if (!hosts.length) {setFailure('projectAccess.invalidSSH'); return;}
      setEntries(hosts); selectHost(hosts[0]);
    } else {
      const parsed = parseDatabaseURI(text);
      if (!parsed) {setFailure('projectAccess.invalidURI'); return;}
      clearAuth(); setDriver(parsed.driver); setHost(parsed.host); setPort(parsed.port); setDB(parsed.database); setUser(parsed.user); setSecret(parsed.secret); setPlain(false);
    }
    setImporting(false);
  }
  async function loadFile(input: HTMLInputElement, config: boolean) {
    const file = input.files?.[0];
    if (!file || busy()) return;
    input.value = '';
    if (!config) {changed(); setFileName(''); setSecret('');}
    setReading(true);
    try {
      if (!file.size || file.size > 65536) throw new Error();
      const text = await file.text();
      if (!mounted) return;
      if (config) importText(text);
      else {setFileName(file.name); setSecret(text);}
    } catch {setFailure(config ? 'projectAccess.invalidSSH' : 'projectAccess.badKey');}
    finally {setReading(false);}
  }
  async function submit() {
    if (busy() || !resource && (!valid() || importing())) return;
    const action = resource ? deleting() ? 'disconnect' : 'check' : 'connect';
    const challenge = ssh && !fingerprint();
    const config = sqlite() ? {driver:'sqlite',database:db().trim()} : {driver:driver(),host:host().trim(),port:account ? 0 : Number(port()),user:user().trim(),database:db().trim(),
      secret:challenge ? '' : secret(),token:challenge ? '' : token(),tenant:tenant().trim(),subscription:subscription().trim(),key:key(),local_plain:local() && plain(),fingerprint:fingerprint()};
    const payload = {action,revision:props.revision,request_id:requestID,...(resource ? {id:resource.id} : {name:name().trim() || suggested(),config})};
    controller = new AbortController();
    setFailure(); setPending(true); setVerified(false);
    try {
      const result = await fetchSessionJSON<{fingerprint?:string}>(`/_redeven_proxy/api/projects/${props.project}/connections`,{
        method:'POST',headers:{'X-Redeven-Project-ID':props.project},signal:controller.signal,body:JSON.stringify(payload),
      });
      if (!mounted) return;
      if (result.fingerprint) {setFingerprint(result.fingerprint); requestID=crypto.randomUUID(); return;}
      clearAuth(); props.refresh();
      if (action === 'check') setVerified(true);
      else {
        if (action==='connect') notify.success(i18n.t('projectAccess.success'),name().trim() || suggested());
        props.close();
      }
    } catch (error) {
      if (!mounted) return;
      const {code,status} = error as {code?:string;status?:number};
      const reason = reasons.find(item => item === code) ?? 'unknown';
      setFailure(status === 403 ? 'projectAccess.denied' : code === 'changed' ? 'projectAccess.changed' : `projectAccess.${reason}`);
      if (code === 'changed' || reason === 'unknown') props.refresh();
    } finally {controller = undefined; setPending(false);}
  }
  function close() {
    if (deleting() && !busy()) {changed(); setDeleting(false); return;}
    if (pending()) {controller?.abort(); props.refresh();}
    props.close();
  }
  const upload = (config:boolean) => <label class="pr-access-file">
    <Upload size={15}/><span>{config ? i18n.t('projectAccess.config') : fileName() || (ssh ? i18n.t('projectAccess.privateKey') : i18n.t('projectAccess.serviceKey'))}</span>
    <input type="file" aria-label={i18n.t(config ? 'projectAccess.config' : ssh ? 'projectAccess.privateKey' : 'projectAccess.serviceKey')} onChange={event => void loadFile(event.currentTarget,config)}/>
  </label>;
  return <Dialog open title={title()} class="max-w-lg" onOpenChange={open => {if (!open) close();}} closeLabel={i18n.t('common.actions.close')}
    footer={<>
      <Show when={resource && !deleting()}><Button size="sm" class="mr-auto text-destructive" variant="ghost" disabled={busy()} onClick={() => {changed(); setDeleting(true);}}><Trash size={14}/>{i18n.t('projectAccess.delete')}</Button></Show>
      <Button size="sm" variant="outline" onClick={close}>{i18n.t(resource && !deleting() && !busy() ? 'common.actions.close' : 'common.actions.cancel')}</Button>
      <Button size="sm" form={formID} type="submit" variant={deleting() ? 'destructive' : 'primary'} loading={pending()} disabled={busy() || !resource && (importing() || !valid())}>
        <Show when={resource && !deleting()}><Refresh size={14}/></Show>
        {i18n.t(deleting() ? 'projectAccess.delete' : resource ? 'projectAccess.check' : fingerprint() ? 'projectAccess.trust' : 'projectAccess.connect')}
      </Button>
    </>}>
    <form id={formID} autocomplete="off" onSubmit={event => {event.preventDefault(); void submit();}} onInput={changed}>
      <fieldset class="pr-brief pr-access" disabled={busy()}>
        <Show when={resource}>{item => <>
          <strong>{item().provider} · {item().connection?.target}</strong>
          <Show when={deleting()} fallback={<p>{i18n.t('projectAccess.verified')} · {new Date(item().connection!.verified_at_ms).toLocaleString(i18n.locale())}</p>}><p>{i18n.t(item().connection?.driver === 'sqlite' ? 'projectSetup.unlink' : 'projectAccess.deleteHint')}</p></Show>
          <Show when={verified()}><div role="status" class="pr-access-success"><CheckCircle size={16}/>{i18n.t('projectAccess.success')}</div></Show>
        </>}</Show>
        <Show when={!resource && !!fingerprint()}>
          <div class="pr-access-success" role="status"><Shield size={17}/>{user()}@{host()}:{port()}</div>
          <code class="pr-access-pin">{fingerprint()}</code><p>{i18n.t('projectAccess.pin')}</p>
          <Button type="button" size="sm" variant="outline" onClick={changed}>{i18n.t('common.actions.back')}</Button>
        </Show>
        <Show when={!resource && !fingerprint()}>
          <Show when={account}>
            <div class="pr-access-providers" role="group" aria-label={i18n.t('projectSources.provider')}>
              <For each={providers}>{value=><button type="button" aria-pressed={driver()===value} onClick={()=>chooseDriver(value)}>
                <Show when={driver()===value}><Check size={14}/></Show>{providerName(value)}
              </button>}</For>
            </div>
            <div class="pr-access-tools"><small>{i18n.t('projectAccess.scope')}</small>
              <a class="pr-access-help" href={cloudProviders[provider()][1]} target="_blank" rel="noopener noreferrer">{i18n.t('projectAccess.help')}<ExternalLink size={13}/></a>
            </div>
            <Show when={driver()==='azure'}><div class="pr-brief-selects"><label>{i18n.t('projectAccess.tenant')}<Input size="sm" required value={tenant()} onInput={event=>setTenant(event.currentTarget.value)}/></label>
              <label>{i18n.t('projectAccess.subscription')}<Input size="sm" required value={subscription()} onInput={event=>setSubscription(event.currentTarget.value)}/></label></div></Show>
            <Show when={needUser()}><label>{idLabel()}<Input size="sm" required value={user()} onInput={event=>setUser(event.currentTarget.value)}/></label></Show>
          </Show>
          <Show when={!account}>
            <div class="pr-access-tools">
              <Show when={database} fallback={upload(true)}><ProjectSelect ariaLabel={i18n.t('projectAccess.database')} value={driver()} options={Object.entries(databases).map(([value,[label]])=>({value,label}))} onChange={value=>chooseDriver(value as Driver)} /></Show>
              <Show when={!sqlite()}><Button size="sm" type="button" variant="ghost" aria-expanded={importing()} onClick={()=>{changed(); setPaste('');setImporting(!importing());}}>{i18n.t(importing() ? 'common.actions.cancel' : ssh ? 'projectAccess.pasteSSH' : 'projectAccess.uri')}</Button></Show>
            </div>
            <Show when={sqlite()}>
              <LocalSourcePicker directory={false} label={i18n.t('projectSetup.sqlite')} path={db()} choose={path => {changed(); setDB(path);}} />
              <small>{i18n.t('projectSetup.readOnly')}</small>
            </Show>
          </Show>
          <Show when={!account && !sqlite()}>
            <Show when={importing()}>
              <Show when={ssh} fallback={<Input type="password" size="sm" autocomplete="new-password" aria-label={i18n.t('projectAccess.uri')} placeholder="postgresql://…" value={paste()} onInput={event=>setPaste(event.currentTarget.value)}/>}>
                <Textarea rows={4} aria-label={i18n.t('projectAccess.pasteSSH')} value={paste()} onInput={event=>setPaste(event.currentTarget.value)}/>
              </Show>
              <Button size="sm" variant="outline" type="button" disabled={!paste().trim()} onClick={()=>importText(paste())}>{i18n.t('projectAccess.fill')}</Button>
            </Show>
            <Show when={entries().length}><ProjectSelect ariaLabel={i18n.t('projectAccess.config')} value={alias()} options={entries().map(item=>({value:item.alias,label:`${item.alias} · ${item.host}`}))} onChange={value=>selectHost(entries().find(entry=>entry.alias===value)!)} /></Show>
            <div class="pr-access-address"><label>{i18n.t('projectAccess.host')}<Input size="sm" required placeholder={ssh ? 'app.example.com' : 'db.example.com'} value={host()} onInput={event=>{setHost(event.currentTarget.value);setPlain(false);}}/></label>
              <label>{i18n.t('projectAccess.port')}<Input size="sm" required inputmode="numeric" maxlength={5} value={port()} onInput={event=>setPort(event.currentTarget.value)}/></label></div>
            <div class="pr-brief-selects"><label>{i18n.t('projectAccess.user')}<Input size="sm" required={needUser()} placeholder={driver()==='redis' ? 'default' : ''} value={user()} onInput={event=>setUser(event.currentTarget.value)}/></label>
              <Show when={database} fallback={<div class="pr-access-auth"><span>{i18n.t('projectAccess.auth')}</span><ProjectSelect ariaLabel={i18n.t('projectAccess.auth')} value={key()?'key':'password'} options={[{value:'password',label:i18n.t('projectAccess.password')},{value:'key',label:i18n.t('projectAccess.privateKey')}]} onChange={value=>{clearAuth(); setKey(value==='key');}}/></div>}>
                <label>{i18n.t(driver()==='redis'?'projectAccess.index':'projectAccess.database')}<Input size="sm" placeholder={driver()==='redis'?'0':undefined} value={db()} onInput={event=>setDB(event.currentTarget.value)}/></label>
              </Show></div>
          </Show>
          <Show when={!sqlite()}><Show when={privateFile()} fallback={<label>{account ? secretLabel() : i18n.t('projectAccess.password')}<Input type="password" autocomplete="new-password" required size="sm" value={secret()} onInput={event=>setSecret(event.currentTarget.value)}/></label>}>
            {upload(false)}
            <Show when={ssh && entries().find(item=>item.alias===alias())?.identity}>{identity=><small>{identity()}</small>}</Show>
          </Show>
          <Show when={['aws','aliyun','tencent'].includes(driver()) || ssh && key()}><label>{i18n.t(ssh?'projectAccess.passphrase':'projectAccess.session')}<Input type="password" autocomplete="new-password" size="sm" value={token()} onInput={event=>setToken(event.currentTarget.value)}/></label></Show>
          <Show when={database}><Show when={local()} fallback={<small>{i18n.t('projectAccess.tls')}</small>}><label class="pr-brief-agent"><input type="checkbox" checked={plain()} onChange={event=>setPlain(event.currentTarget.checked)}/>{i18n.t('projectAccess.plain')}</label></Show></Show>
          </Show>
          <label>{i18n.t('projects.name')}<Input size="sm" maxlength={160} placeholder={suggested()} value={name()} onInput={event=>setName(event.currentTarget.value)}/></label>
          <Show when={!sqlite()}><small class="pr-access-note"><Shield size={15}/>{i18n.t('projectAccess.note')}</small></Show>
        </Show>
        <Show when={failure()}>{reason=><p role="alert">{i18n.t(reason())}</p>}</Show>
      </fieldset>
    </form>
  </Dialog>;
}
