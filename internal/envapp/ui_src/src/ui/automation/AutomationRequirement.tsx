import { Show, createMemo, createSignal, createEffect, onCleanup } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { AutomationChoice } from './AutomationChoice';
import { LocalApiError } from '../services/localApi';
import { request, type Run } from './api';

export function AutomationRequirement(props: {
  run: Run; t: (key:string) => string; busy: boolean;
  onDirty?: (value: boolean) => void;
  submit: (payload: unknown) => Promise<void>;
}) {
  const [text, setText] = createSignal('');
  createEffect(() => props.onDirty?.(text().length > 0));
  onCleanup(() => props.onDirty?.(false));
  const [target, setTarget] = createSignal('');
  const [preview, setPreview] = createSignal<string[]>();
  const [failure, setFailure] = createSignal(false);
  const [refresh, setRefresh] = createSignal(0);
  const nodes = () => props.run.execution ?? props.run.definition.nodes;
  const labels = createMemo(() => new Map(nodes().map(n => [n.id,n])));
  const label = (id: string) => {
    const n = labels().get(id);
    return [n?.title ?? id, n?.assigned_item?.id, n?.iteration && props.t('runView.iteration') + ' ' + n.iteration].filter(Boolean).join(' · ');
  };
  createEffect(() => {
    refresh();
    const id = props.run.id, revision = props.run.revision, scope = target();
    setFailure(false); setPreview(undefined);
    if (!scope) { setPreview(nodes().map(n => n.id)); return; }
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    void request<{revision:number; steps: Record<string,boolean>}>('/runs/' + id + '/impact', {target:scope}, controller.signal).then(result => {
      if (!controller.signal.aborted) {
        if (result.revision === revision) setPreview(Object.keys(result.steps)); else setFailure(true);
      }
    }).catch(() => { if (!controller.signal.aborted) setFailure(true); });
  });
  let intent: {id:string; text:string; target:string; basis:number; revision:number} | undefined;
  return <form class="automation-context-compose" onSubmit={event => {
    event.preventDefault();
    if (!preview() || !text().trim() || props.busy) return;
    if (!intent || intent.text !== text() || intent.target !== target()) intent = { id: crypto.randomUUID(), text: text(), target: target(), basis: props.run.context_revision, revision: props.run.revision };
    void props.submit(intent).then(() => { setText(''); intent = undefined; }, error => {
      if (error instanceof LocalApiError && ['AUTOMATION_INVALID','AUTOMATION_CONFLICT','AUTOMATION_UNAUTHORIZED'].includes(error.code)) intent = undefined;
      setFailure(true);
    });
  }}>
    <label class="automation-field"><span>{props.t('requirement')}</span><textarea rows={3} disabled={props.busy} value={text()} onInput={e => setText(e.currentTarget.value)} /></label>
    <AutomationChoice label={props.t('runtime.impact')} value={target() || '*'} disabled={props.busy}
      items={[{id:'*',label:props.t('runtime.whole')}, ...nodes().filter(n => n.kind !== 'trigger').map(n => ({id:n.id,label:label(n.id)}))]}
      onChange={v => setTarget(v === '*' ? '' : v)} />
    <Show when={preview()}>{ids => <details><summary>{props.t('runtime.impact')} · {ids().length}</summary><p>{ids().map(label).join(' · ')}</p></details>}</Show>
    <Show when={failure()}><Button type="button" variant="ghost" onClick={() => setRefresh(n => n+1)}>{props.t('refresh')}</Button></Show>
    <Button type="submit" variant="secondary" size="sm" disabled={!text().trim() || !preview() || props.busy}>{props.t('contribute')}</Button>
  </form>;
}
