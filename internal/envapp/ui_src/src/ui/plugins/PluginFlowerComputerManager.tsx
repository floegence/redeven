import { Show, createMemo, createResource, createSignal } from 'solid-js';
import '../flower-feature.css';
import { Button, Select } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import type { EnvAppTranslationKey } from '../i18n/locales';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { computerManagementAdapter } from '../../../../../flower_ui/host/computerUseAdapter';
import { FlowerComputerConnections } from '../../../../../flower_ui/src/FlowerComputerConnections';
import { createLocalizedFlowerSurfaceCopy } from '../../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';

/** Official computer settings run in the authenticated parent. Global setup
 * keeps its existing product route; conversation actions use exact ownership. */
export default function PluginFlowerComputerManager(props: {
  scope: { installation: string; binding_id: string; conversation_id: string };
  threadID: string; fullAccess: boolean; title: string; signal: AbortSignal;
  proposal?: { candidate_ref?: string; kind?: string; access?: { origins?: string[]; apps?: string[]; allow_foreground?: boolean } };
  onContinue: () => Promise<void>;
}) {
  const i18n = useI18n();
  const copy = createMemo(() => createLocalizedFlowerSurfaceCopy({ locale: i18n.locale(),
    t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) }));
  const management = computerManagementAdapter(async (method, path, body, signal) => {
    const abort = signal ? AbortSignal.any([signal,props.signal]) : props.signal;
    const url = new URL(path, 'https://parent.invalid');
    const actions: Record<string,string> = {
      'GET /_redeven_proxy/api/ai/computer/access':'access.get', 'PUT /_redeven_proxy/api/ai/computer/access':'access.set',
      'GET /_redeven_proxy/api/ai/computer/candidates':'candidates.list', 'POST /_redeven_proxy/api/ai/computer/candidates':'candidates.discover',
      'POST /_redeven_proxy/api/ai/computer/select':'candidate.select', 'POST /_redeven_proxy/api/ai/computer/reveal':'target.reveal',
    };
    const operation = actions[`${method} ${url.pathname}`];
    if (!operation) return fetchSessionJSON(path, { method,signal:abort,...(body===undefined?{}:{body:JSON.stringify(body)}) });
    const input = (body ?? {}) as Record<string,unknown>;
    return fetchSessionJSON('/_redeven_proxy/api/plugins/flower/computer', { method:'POST',signal:abort,body:JSON.stringify({ ...props.scope,operation,
      ...(operation==='access.set'?{access:body}:{}),...(operation==='candidates.discover'?{cdp_url:input.cdp_url}:{}),
      ...(operation==='candidate.select'?{candidate_ref:input.candidate_ref}:{}),...(operation==='target.reveal'?{target_id:input.target_id}:{}) }) });
  },`plugin:${props.scope.installation}:${props.scope.binding_id}`);
  const [selection,setSelection] = createSignal(props.proposal?.candidate_ref ?? '');
  const [selecting,setSelecting] = createSignal(false);
  const [selectionError,setSelectionError] = createSignal('');
  const [inventory] = createResource(() => props.proposal?.candidate_ref, () => management.listCandidates(props.threadID));
  const choose = async () => {
    if (selecting() || !inventory()?.candidates.some(item=>item.candidate_ref===selection() && item.target_id)) return;
    setSelecting(true);setSelectionError('');
    try { await management.selectCandidate(props.threadID,selection());await props.onContinue(); }
    catch { if (!props.signal.aborted) setSelectionError(copy().computer.selectionFailed); }
    finally {setSelecting(false);}
  };
  return <><Show when={props.proposal?.candidate_ref}><div class="space-y-3">
    <Select ariaLabel={copy().computer.target} value={selection()} onOptionSelect={option=>setSelection(option.value)} options={(inventory()?.candidates ?? []).filter(item=>item.target_id).map(item=>({value:item.candidate_ref,label:item.display_name}))} />
    <p class="text-sm text-muted-foreground">{copy().computer.selectionScope}</p>
    <Show when={selectionError() || inventory.error}><p role="alert">{selectionError() || copy().computer.selectionFailed}</p></Show>
    <Button disabled={selecting() || !inventory()?.candidates.some(item=>item.candidate_ref===selection() && item.target_id)} onClick={()=>void choose()}>{copy().computer.confirmTarget}</Button>
  </div></Show><FlowerComputerConnections embedded open onOpenChange={() => {}} threadID={props.threadID}
    fullAccess={props.fullAccess} copy={copy().computer} onContinue={props.onContinue}
    connectionOnly={props.proposal?.kind==='connection'} installationOnly={props.proposal?.kind==='installation'} desktopSetup={props.proposal?.kind==='desktop_setup'}
    requested={{origin:props.proposal?.access?.origins?.at(-1),app:props.proposal?.access?.apps?.at(-1),foreground:props.proposal?.access?.allow_foreground}}
    adapter={{runtime:{runtime_id:props.scope.binding_id,runtime_kind:'env_local',carrier_kind:'runtime',display_name:props.title,subtitle:''},canMutate:true,computerManagement:management}} /></>;
}
