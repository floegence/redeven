import { Show, createMemo, createSignal } from 'solid-js';
import { Button, Dialog, DialogPlacementProvider } from '@floegence/floe-webapp-core/ui';
import type { FlowerSurfaceCopy } from '../copy';

type Quote = Readonly<{ owner: unknown; text: string; comment: string; editing: boolean }>;

export function FlowerPassageQuoteDialog(props: {
  copy: FlowerSurfaceCopy; owner: unknown; quote?: Quote; disabled: boolean; privateTranscript?: boolean;
  onComment: (value: string) => void; onSave: () => void; onClose: () => void;
}) {
  const [present, setPresent] = createSignal(false);
  const active = () => props.quote?.owner === props.owner ? props.quote : undefined;
  const displayed = createMemo<Quote | undefined>(previous => active() ?? (present() && previous?.owner === props.owner ? previous : undefined));
  return <DialogPlacementProvider mode="global"><Dialog open={!!active()} title={props.copy.threadList.quoteHere} closeLabel={props.copy.computer.close}
    presentation="dialog" onPresenceChange={setPresent} onOpenChange={open => { if (!open) props.onClose(); }}
    footer={<Button size="sm" variant="primary" disabled={!active()?.comment.trim() || props.disabled} onClick={props.onSave}>
      {displayed()?.editing ? props.copy.threadList.save : props.copy.threadList.addToDraft}
    </Button>}>
    <Show when={displayed()}><div data-flower-private-transcript={props.privateTranscript ? '' : undefined} class="flex min-w-0 flex-col gap-3">
      <blockquote class="m-0 max-h-32 overflow-auto whitespace-pre-wrap break-words border-l-2 border-primary/50 pl-3 text-sm text-muted-foreground">{displayed()?.text}</blockquote>
      <textarea class="min-h-20 resize-y rounded-md border bg-background p-2 text-sm" aria-label={props.copy.threadList.comment} placeholder={props.copy.threadList.comment}
        value={displayed()?.comment ?? ''} onInput={e => props.onComment(e.currentTarget.value)} />
    </div></Show>
  </Dialog></DialogPlacementProvider>;
}
