import { For, Show, createResource, createSignal, onCleanup, type Accessor } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { fetchSessionJSON } from '../services/sessionHTTP';
import type { ConfirmationQueueEntry, PluginConfirmationQueue } from './PluginConfirmationQueue';
import { projectConfirmationPlan } from './PluginConfirmationDialog';
import './pluginReviewDialog.css';

type Review = {
  review_id: string; approved: boolean;
  items: { interaction: { id: string; approval: { label: string; description?: string; command?: string; targets?: string[] } }; method?: string; arguments?: unknown; plan?: unknown }[];
};
const endpoint = '/_redeven_proxy/api/plugins/flower/approval';

export function PluginFlowerApprovalDialog(props: {
  entry: ConfirmationQueueEntry; queue: PluginConfirmationQueue; onPresented: () => void; approvalArmed: Accessor<boolean>;
}) {
  const i18n = useI18n();
  const input = props.entry.intent.params ?? {};
  const scope = { installation: props.entry.owner.pluginInstanceID, binding_id: String(input.binding_id ?? ''), conversation_id: String(input.conversation_id ?? '') };
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal('');
  const [review] = createResource(async () => {
    try {
      const approval: unknown = JSON.parse(String(input.approval_json ?? ''));
      const result = await fetchSessionJSON<Review>(endpoint, { method: 'POST', body: JSON.stringify({ ...scope, approval }), signal: controller.signal });
      if (!controller.signal.aborted) props.onPresented();
      return result;
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
      return undefined;
    }
  });
  const cancel = () => { if (!saving()) props.queue.rejectActive(props.entry.id); };
  const confirm = async () => {
    const current = review();
    if (!current || saving() || !props.approvalArmed() || !props.entry.owner.canConfirm()) return;
    setSaving(true); setError('');
    try {
      await fetchSessionJSON(endpoint, { method: 'PUT', body: JSON.stringify({ ...scope, review_id: current.review_id }), signal: controller.signal });
      if (!controller.signal.aborted) props.queue.approveActive(props.entry.id);
    } catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setSaving(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open) cancel(); }} title={i18n.t('uiCopy.pluginFlower.review')}
    class="plugin-review-dialog plugin-review-dialog-wide bg-background"
    footer={<div class="flex justify-end gap-2">
      <Button variant="outline" disabled={saving()} onClick={cancel}>{i18n.t('common.actions.cancel')}</Button>
      <Button loading={saving()} disabled={!review() || !props.approvalArmed()} onClick={() => void confirm()} data-plugin-flower-approve>{i18n.t('common.actions.confirm')}</Button>
    </div>}>
    <div class="space-y-4" data-plugin-flower-approval>
      <p class="font-medium">{props.entry.owner.displayName || props.entry.owner.pluginID}</p>
      <Show when={review.loading}><p role="status">{i18n.t('common.status.loading')}</p></Show>
      <Show when={error()}><p role="alert" class="break-words text-sm text-destructive">{error()}</p></Show>
      <Show when={review()}>{value => <>
        <p>{i18n.t(value().approved ? 'uiCopy.pluginFlower.approveSelected' : 'uiCopy.pluginFlower.rejectSelected')}</p>
        <For each={value().items}>{item => {
          const plan = projectConfirmationPlan(item.plan);
          return <section class="space-y-3 rounded-lg border p-4">
            <p class="font-medium">{plan.summary[0] || item.interaction.approval.label}</p>
            <Show when={plan.summary.length > 1}><For each={plan.summary.slice(1)}>{line => <p class="text-sm">{line}</p>}</For></Show>
            <Show when={plan.target || item.interaction.approval.targets?.length}><p class="break-words text-sm">{plan.target || item.interaction.approval.targets?.join(', ')}</p></Show>
            <Show when={item.interaction.approval.command}><pre class="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{item.interaction.approval.command}</pre></Show>
            <Show when={item.method}><p class="break-words font-mono text-xs text-muted-foreground">{item.method}</p></Show>
            <Show when={item.arguments !== undefined}><details><summary class="cursor-pointer text-sm">{i18n.t('uiCopy.chat.input')}</summary><pre class="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{JSON.stringify(item.arguments, null, 2)}</pre></details></Show>
            <Show when={item.plan !== undefined}><details><summary class="cursor-pointer text-sm">{i18n.t('uiCopy.pluginFlower.plan')}</summary><pre class="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{JSON.stringify(item.plan, null, 2)}</pre></details></Show>
          </section>;
        }}</For>
      </>}</Show>
    </div>
  </Dialog>;
}
