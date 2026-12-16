import { For, Show, createEffect, createSignal, on } from "solid-js";
import { Button, Dialog, StableText } from "@floegence/floe-webapp-core/ui";
import { ArrowRight, RefreshCw } from "lucide-solid";
import { LocalApiError } from "../services/localApi";
import { NodeIcon } from "./AutomationCanvas";
import { runRecovery } from "./runView";
import type { Run, RetryRequest } from "./api";

export function AutomationRunRecovery(props: {
  open: boolean; run: Run; t: (key: string) => string; ready: boolean; canWrite: boolean;
  onClose: () => void; onRetry: (request: RetryRequest) => Promise<void>;
  onRefresh: () => Promise<void>; onWorkflow?: () => void;
}) {
  const [instruction, setInstruction] = createSignal("");
  const [pending, setPending] = createSignal(false);
  const [request, setRequest] = createSignal<RetryRequest>();
  const [error, setError] = createSignal("");
  const plan = () => runRecovery(props.run);
  createEffect(on(() => props.open, open => {
    if (open && error() !== "network") { setRequest(undefined); setError(""); }
  }));
  const submit = async () => {
    if (pending() || !props.ready || !props.canWrite) return;
    const intent = request() ?? { id: crypto.randomUUID(), revision: props.run.revision, instruction: instruction().trim() };
    setRequest(intent); setPending(true); setError("");
    try { await props.onRetry(intent); setInstruction(""); setRequest(undefined); props.onClose(); }
    catch (err) { setError(err instanceof LocalApiError && err.status >= 400 && err.status < 500 ? err.status === 403 ? "denied" : err.status === 409 ? "stale" : "unavailable" : "network"); }
    finally { setPending(false); }
  };
  const refresh = async () => {
    setPending(true);
    try {
      await props.onRefresh();
      const intent = request();
      if (intent && props.run.retries?.some(receipt => receipt.id === intent.id)) { setInstruction(""); props.onClose(); }
      setRequest(undefined); setError("");
    } catch { setError("network"); }
    finally { setPending(false); }
  };
  return <Dialog open={props.open} onOpenChange={open => { if (!open && !pending()) props.onClose(); }} title={props.t("recovery.continue")}>
    <form class="automation-recovery" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <p class="automation-recovery-intro">{props.t((["capacity", "effect", "loopLimit"].includes(plan().reason) ? "runtime." : "recovery.") + (plan().reason || "help"))}</p>
      <Show when={plan().failed.length}><ul class="automation-recovery-steps"><For each={plan().failed}>{node => <li><NodeIcon kind={node.kind} size={17} /><span class="automation-recovery-step-title">{node.title}</span><span class="automation-status" data-state="failed">{props.t("states.failed")}</span></li>}</For></ul></Show>
      <Show when={!plan().reason || error() === "network"}>
        <label class="automation-recovery-compose"><span>{props.t("recovery.guidance")}</span><textarea rows={4} maxLength={4000} value={instruction()} disabled={pending() || !!request()} placeholder={props.t("recovery.placeholder")} onInput={event => setInstruction(event.currentTarget.value)} /></label>
      </Show>
      <Show when={error()}><p class="automation-recovery-feedback" role="alert">{props.t(`recovery.${error()}`)}</p></Show>
      <Show when={!props.canWrite}><p class="automation-recovery-feedback">{props.t("recovery.readOnly")}</p></Show>
      <footer>
        <Show when={props.onWorkflow}><Button variant="ghost" size="sm" disabled={pending()} onClick={() => { props.onClose(); props.onWorkflow?.(); }}>{props.t("history.openWorkflow")}</Button></Show>
        <div>
          <Show when={!!plan().reason || !!error() && error() !== "network"} fallback={<Button type="submit" size="sm" loading={pending()} icon={ArrowRight} disabled={pending() || !props.ready || !props.canWrite}><StableText reserve={[props.t("recovery.sending"), props.t("recovery.submit")]}>{pending() ? props.t("recovery.sending") : props.t("recovery.submit")}</StableText></Button>}>
            <Button variant="secondary" size="sm" disabled={pending() || !props.ready} onClick={() => void refresh()}><RefreshCw size={14}/>{props.t("refresh")}</Button>
          </Show>
        </div>
      </footer>
    </form>
  </Dialog>;
}
