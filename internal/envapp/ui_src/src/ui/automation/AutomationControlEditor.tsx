import { parseAutomationJSON } from "./exactJSON";
import { For, Show, type JSX } from "solid-js";
import { Button, Checkbox } from "@floegence/floe-webapp-core/ui";
import { ChevronDown, ChevronRight, ChevronUp, Layers, SlidersHorizontal } from "lucide-solid";
import { useI18n } from '../i18n';
import { inspectorCopy } from './automationInspectorMessages';
import { AutomationTaskResult } from './AutomationTaskResult';
import { AutomationChoice } from "./AutomationChoice";
import { calendarCadence, weekdayChoices } from './calendarCadence';
import { AutomationReferences } from "./AutomationReferences";
import { dependencies, type FlowNode } from "./api";

type Props = {
  node: FlowNode;
  nodes: FlowNode[];
  disabled: boolean;
  t: (key: string) => string;
  onChange: (patch: Partial<FlowNode>) => void;
  onOpenBlock: () => void;
  expanded?: boolean;
  onValidity: (field: string, invalid: boolean) => void;
  draftValue: (field: string) => string | undefined;
  onDraft: (field: string, value: string) => void;
  discard: (field: string) => void;
  taskConnections: JSX.Element;
  onTrigger: (enabled: boolean) => void;
  triggerEnabled: boolean;
  earlierPlan?: boolean;
  canActivate: boolean;
  prepareLabel?: string; onPrepare?: () => void;
};
export function AutomationControlEditor(props: Props) {
  const i18n = useI18n();
  const copy = () => inspectorCopy[i18n.locale()];
  const field = (
    label: string,
    value: number,
    change: (value: number) => void,
    max = 100,
    min = 1,
  ) => (
    <label class="automation-control-number">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={props.draftValue(label) ?? value}
        disabled={props.disabled}
        onInput={(event) => {
          props.onDraft(label, event.currentTarget.value);
          const valid =
            event.currentTarget.value !== "" &&
            event.currentTarget.validity.valid;
          props.onValidity(label, !valid);
          if (valid) change(event.currentTarget.valueAsNumber);
        }}
      />
    </label>
  );
  const trigger = (patch: Partial<NonNullable<FlowNode["trigger"]>>) =>
    props.onChange({ trigger: { ...props.node.trigger!, ...patch } });
  const condition = (patch: Partial<NonNullable<FlowNode["condition"]>>) =>
    props.onChange({
      condition: {
        node_id: "",
        field: "ok",
        equals: true,
        ...props.node.condition,
        ...patch,
      },
    });
  const jsonField = (
    label: string,
    value: unknown,
    change: (value: unknown) => void,
    rows = 3,
    key = label,
  ) => (
    <label class="automation-control-input">
      <span>{label}</span>
      <textarea
        rows={rows}
        disabled={props.disabled}
        value={props.draftValue(key) ?? JSON.stringify(value, null, 2)}
        onInput={(event) => {
          props.onDraft(key, event.currentTarget.value);
          try {
            const parsed: unknown = parseAutomationJSON(event.currentTarget.value);
            change(parsed);
            props.onValidity(key, false);
            event.currentTarget.setCustomValidity("");
          } catch {
            props.onValidity(key, true);
            event.currentTarget.setCustomValidity(props.t("flow.invalidJSON"));
          }
        }}
      />
    </label>
  );
  return (
    <div class="automation-control-editor">
      <Show when={props.node.kind === "task"}>
        <label class="automation-task-instruction"><span>{props.t("instruction")}</span><textarea
          class="automation-prompt-editor"
          rows={6}
          aria-label={props.t("instruction")}
          placeholder={props.t("instructionPlaceholder")}
          value={props.node.instruction ?? ""}
          disabled={props.disabled}
          onInput={(event) =>
            props.onChange({ instruction: event.currentTarget.value })
          }
        />
        </label>
        <div class="automation-task-properties">
          <AutomationReferences values={props.node.references ?? []} disabled={props.disabled}
            t={props.t} onChange={references => props.onChange({ references })} />
          {props.taskConnections}
          <details class="automation-task-advanced">
            <summary class="automation-inspector-row"><SlidersHorizontal size={15} />{props.t('advanced')}<ChevronRight size={15} class="automation-inspector-chevron" /></summary>
            <div class="automation-task-options">
              <Show when={props.node.tool} fallback={
                <AutomationTaskResult schema={props.node.output_schema} disabled={props.disabled} invalidMessage={props.t('flow.invalidJSON')}
                  removeLabel={i18n.t('common.actions.delete')} draftValue={props.draftValue} onDraft={props.onDraft} discard={props.discard}
                  onValidity={props.onValidity} onChange={output_schema => props.onChange({ output_schema })} />
              }>
                <div class="automation-task-setting"><span>{props.t('kinds.tool')}</span><code class="break-all">{props.node.tool}</code></div>
                {jsonField(props.t('parameters'), props.node.parameters ?? {}, parameters => props.onChange({ parameters }), 5, 'parameters')}
                <Button variant="outline" size="sm" disabled={props.disabled} onClick={() => {
                  props.discard('parameters');
                  props.onChange({ tool: undefined, parameters: undefined });
                }}>{copy().flower}</Button>
              </Show>
            </div>
          </details>
        </div>
      </Show>
      <Show when={props.node.kind === "parallel" || props.node.kind === "loop"}>
        <Button
          variant="secondary"
          class="automation-open-block"
          onClick={props.onOpenBlock}
        >
          <Layers size={16} />
          <span>{props.t(props.expanded ? "flow.collapseBlock" : "flow.openBlock")}</span>
          <span>{props.node.steps?.length ?? 0}</span>
          <Show when={props.expanded} fallback={<ChevronDown size={14} />}><ChevronUp size={14} /></Show>
        </Button>
        {field(
          props.t("concurrency"),
          props.node.concurrency ?? 2,
          (concurrency) => props.onChange({ concurrency }),
          16,
        )}
        <Show when={props.node.kind === "loop"}>
          {field(
            props.t("flow.iterations"),
            props.node.loop?.max_iterations ?? 3,
            (max_iterations) =>
              props.onChange({ loop: { ...props.node.loop, max_iterations } }),
          )}
          <details class="automation-disclosure">
            <summary>{props.t("flow.until")}</summary>
            <AutomationChoice
              label={props.t("dependencies")}
              value={props.node.loop?.until?.node_id ?? ""}
              disabled={props.disabled}
              items={[
                { id: "", label: props.t("flow.fixedCount") },
                ...(props.node.steps ?? []).map((node) => ({
                  id: node.id,
                  label: node.title,
                })),
              ]}
              onChange={(node_id) =>
                props.onChange({
                  loop: {
                    max_iterations: props.node.loop?.max_iterations ?? 3,
                    until: node_id
                      ? { node_id, field: "ok", equals: true }
                      : undefined,
                  },
                })
              }
            />
            <Show when={props.node.loop?.until}>
              <label class="automation-control-input">
                <span>{props.t("field")}</span>
                <input
                  disabled={props.disabled}
                  value={props.node.loop?.until?.field ?? ""}
                  onInput={(event) =>
                    props.onChange({
                      loop: {
                        ...props.node.loop!,
                        until: {
                          ...props.node.loop!.until!,
                          field: event.currentTarget.value,
                        },
                      },
                    })
                  }
                />
              </label>
              {jsonField(
                props.t("equals"),
                props.node.loop?.until ? props.node.loop.until.equals : true,
                (equals) =>
                  props.onChange({
                    loop: {
                      ...props.node.loop!,
                      until: { ...props.node.loop!.until!, equals },
                    },
                  }),
              )}
            </Show>
          </details>
        </Show>
        <Show when={props.node.kind === "parallel"}>
          <AutomationChoice
            label={props.t("itemsFrom")}
            value={props.node.items_from || (props.node.items ? "@items" : "")}
            disabled={props.disabled}
            items={[
              { id: "", label: props.t("flow.once") },
              { id: "@items", label: props.t("flow.itemList") },
              ...props.nodes
                .filter((node) => dependencies(props.node).includes(node.id))
                .map((node) => ({ id: node.id, label: node.title })),
            ]}
            onChange={(value) =>
              props.onChange({
                items_from: value === "@items" ? "" : value,
                items: value === "@items" ? [] : undefined,
              })
            }
          />
          <Show when={props.node.items !== undefined}>
            {jsonField(
              props.t("flow.itemList"),
              props.node.items,
              (value) => {
                if (!Array.isArray(value)) throw new Error("array required");
                props.onChange({ items: value as FlowNode["items"] });
              },
              5,
            )}
          </Show>
          <Checkbox
            size="sm"
            label={props.t("partial")}
            checked={props.node.join_policy === "partial"}
            disabled={props.disabled}
            onChange={(checked) =>
              props.onChange({ join_policy: checked ? "partial" : "all" })
            }
          />
        </Show>
      </Show>
      <Show when={props.node.kind === "trigger" && props.node.trigger}>
        <AutomationChoice
          label={props.t("flow.trigger")}
          value={props.node.trigger!.mode}
          disabled={props.disabled}
          items={["manual", "schedule", "event", "call", "completion"].map(
            (value) => ({ id: value, label: props.t(`flow.${value}`) }),
          )}
          onChange={(mode) =>
            trigger({
              mode: mode as NonNullable<FlowNode["trigger"]>["mode"],
              capacity:
                mode === "completion" ? 1 : props.node.trigger!.capacity,
              cadence:
                mode === "completion"
                  ? { kind: "completion", interval_ms: 60000 }
                  : mode === "schedule"
                    ? { kind: "interval", interval_ms: 3600000 }
                    : undefined,
            })
          }
        />
        <Show when={props.node.trigger?.mode === "schedule"}>
          <AutomationChoice
            label={props.t("schedule")}
            value={props.node.trigger!.cadence!.kind}
            disabled={props.disabled}
            items={["interval", "daily", "weekly"].map((id) => ({
              id,
              label: props.t(id),
            }))}
            onChange={(kind) =>
              trigger({
                cadence:
                  kind === "daily" || kind === "weekly"
                    ? calendarCadence(kind, props.node.trigger?.cadence)
                    : { kind, interval_ms: 3600000 },
              })
            }
          />
        </Show>
        <Show when={props.node.trigger?.cadence?.kind === "weekly"}>
          <AutomationChoice label={props.t('weekday')} disabled={props.disabled}
            items={weekdayChoices(i18n.locale())} value={String(props.node.trigger?.cadence?.weekday)}
            onChange={value => trigger({cadence:{...props.node.trigger!.cadence!,weekday:Number(value)}})} />
        </Show>
        <Show when={props.node.trigger?.cadence?.kind === "daily" || props.node.trigger?.cadence?.kind === "weekly"}>
          <label class="automation-control-input">
            <span>{props.t("time")}</span>
            <input
              type="time"
              disabled={props.disabled}
              value={`${String(props.node.trigger!.cadence!.hour ?? 0).padStart(2, "0")}:${String(props.node.trigger!.cadence!.minute ?? 0).padStart(2, "0")}`}
              onInput={(event) => {
                const [hour, minute] = event.currentTarget.value
                  .split(":")
                  .map(Number);
                if (Number.isFinite(hour) && Number.isFinite(minute))
                  trigger({
                    cadence: { ...props.node.trigger!.cadence!, hour, minute },
                  });
              }}
            />
          </label>
          <label class="automation-control-input">
            <span>{props.t("timezone")}</span>
            <input
              disabled={props.disabled}
              value={props.node.trigger?.cadence?.timezone ?? ""}
              onInput={(event) =>
                trigger({
                  cadence: {
                    ...props.node.trigger!.cadence!,
                    timezone: event.currentTarget.value,
                  },
                })
              }
            />
          </label>
        </Show>
        <Show
          when={
            props.node.trigger?.cadence &&
            props.node.trigger.cadence.kind !== "daily" && props.node.trigger.cadence.kind !== "weekly"
          }
        >
          {field(
            props.t("flow.seconds"),
            (props.node.trigger!.cadence!.interval_ms ?? 3600000) / 1000,
            (seconds) =>
              trigger({
                cadence: {
                  ...props.node.trigger!.cadence!,
                  interval_ms: seconds * 1000,
                },
              }),
            604800,
          )}
        </Show>
        <details class="automation-disclosure">
          <summary>{props.t("advanced")}</summary>
          {jsonField(
            props.t("flow.runInput"),
            props.node.trigger?.input ?? {},
            (input) => trigger({ input }),
          )}
          <Show when={props.node.trigger?.mode !== "completion"}>
            <AutomationChoice
              label={props.t("overlap")}
              value={props.node.trigger!.overlap}
              disabled={props.disabled}
              items={["skip", "queue", "allow"].map((id) => ({
                id,
                label: props.t(id === "allow" ? "flow.allowConcurrent" : id),
              }))}
              onChange={(overlap) =>
                trigger({ overlap: overlap as "skip" | "queue" | "allow" })
              }
            />
            {field(
              props.t("flow.capacity"),
              props.node.trigger!.capacity,
              (capacity) => trigger({ capacity }),
              16,
            )}
          </Show>
          <Show when={props.node.trigger?.overlap === "queue"}>
            {field(
              props.t("flow.queueLimit"),
              props.node.trigger!.queue_limit,
              (queue_limit) => trigger({ queue_limit }),
            )}
          </Show>
          {field(
            props.t("flow.maxRuns"),
            props.node.trigger!.max_runs ?? 0,
            (max_runs) => trigger({ max_runs }),
            1000000,
            0,
          )}
          <label class="automation-control-input">
            <span>{props.t("flow.stopAt")}</span>
            <input
              type="datetime-local"
              disabled={props.disabled}
              value={
                props.node.trigger?.stop_at
                  ? new Date(
                      new Date(props.node.trigger.stop_at).getTime() -
                        new Date(
                          props.node.trigger.stop_at,
                        ).getTimezoneOffset() *
                          60000,
                    )
                      .toISOString()
                      .slice(0, 16)
                  : ""
              }
              onInput={(event) =>
                trigger({
                  stop_at: event.currentTarget.value
                    ? new Date(event.currentTarget.value).toISOString()
                    : undefined,
                })
              }
            />
          </label>
          <Show when={props.node.trigger?.mode === "completion"}>
            <Checkbox
              size="sm"
              label={props.t("flow.continueOnFailure")}
              checked={props.node.trigger?.continue_on_failure ?? false}
              disabled={props.disabled}
              onChange={(continue_on_failure) =>
                trigger({ continue_on_failure })
              }
            />
          </Show>
        </details>
        <Show when={props.node.trigger?.mode !== "manual"}>
          <Show when={props.earlierPlan}><p>{props.t('runtime.earlier')}</p></Show>
          <Button
            variant="secondary"
            disabled={props.disabled}
            onClick={() => props.canActivate || props.triggerEnabled ? props.onTrigger(!props.triggerEnabled) : props.onPrepare?.()}
          >
            {!props.triggerEnabled && !props.canActivate ? props.prepareLabel : props.t(
              props.triggerEnabled ? "flow.pauseTrigger" : "flow.enableTrigger",
            )}
          </Button>
        </Show>
      </Show>
      <Show when={props.node.kind === "wait" && props.node.wait}>
        <AutomationChoice
          label={props.t("flow.wait")}
          value={props.node.wait!.mode}
          disabled={props.disabled}
          items={["approval", "duration", "event"].map((value) => ({
            id: value,
            label: props.t(`flow.${value === "event" ? "eventWait" : value}`),
          }))}
          onChange={(mode) =>
            props.onChange({
              wait: {
                mode: mode as NonNullable<FlowNode["wait"]>["mode"],
                seconds: 60,
                event: "ready",
              },
            })
          }
        />
        <Show when={props.node.wait?.mode === "duration"}>
          {field(
            props.t("flow.seconds"),
            props.node.wait?.seconds ?? 60,
            (seconds) =>
              props.onChange({ wait: { ...props.node.wait!, seconds } }),
            604800,
          )}
        </Show>
        <Show when={props.node.wait?.mode === "event"}>
          <label class="automation-control-input">
            <span>{props.t("flow.event")}</span>
            <input
              disabled={props.disabled}
              value={props.node.wait?.event ?? ""}
              onInput={(event) =>
                props.onChange({
                  wait: {
                    ...props.node.wait!,
                    event: event.currentTarget.value,
                  },
                })
              }
            />
          </label>
        </Show>
      </Show>
      <Show when={props.node.kind === "condition"}>
        <AutomationChoice
          label={props.t("dependencies")}
          value={props.node.condition?.node_id ?? ""}
          disabled={props.disabled}
          items={props.nodes
            .filter((node) => dependencies(props.node).includes(node.id))
            .map((node) => ({ id: node.id, label: node.title }))}
          onChange={(node_id) => condition({ node_id })}
        />
        <label class="automation-control-input">
          <span>{props.t("field")}</span>
          <input
            disabled={props.disabled}
            value={props.node.condition?.field ?? ""}
            onInput={(event) => condition({ field: event.currentTarget.value })}
          />
        </label>
        {jsonField(
          props.t("equals"),
          props.node.condition ? props.node.condition.equals : true,
          (equals) => condition({ equals }),
          1,
        )}
      </Show>
      <For
        each={dependencies(props.node).filter(
          (id) =>
            props.nodes.find((node) => node.id === id)?.kind === "condition",
        )}
      >
        {(id) => (
          <AutomationChoice
            label={props.nodes.find((node) => node.id === id)!.title}
            value={props.node.branches?.[id] ?? "true"}
            disabled={props.disabled}
            items={[
              { id: "true", label: props.t("flow.matches") },
              { id: "false", label: props.t("flow.otherwise") },
            ]}
            onChange={(value) =>
              props.onChange({
                branches: {
                  ...props.node.branches,
                  [id]: value as "true" | "false",
                },
              })
            }
          />
        )}
      </For>
    </div>
  );
}
