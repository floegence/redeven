import { createMemo, Show } from "solid-js";
import { Button, Checkbox, Dropdown } from "@floegence/floe-webapp-core/ui";
import { ChevronDown, Cpu, FolderOpen, Gauge, Timer } from "lucide-solid";
import { FlowerIcon } from "../icons/FlowerIcon";
import { AutomationReferences } from "./AutomationReferences";
import type { Definition } from "./api";
import "./automation-settings.css";

export type AutomationWorkflowSettingsProps = {
  definition: Definition;
  models: { id: string; label?: string }[];
  canWrite: boolean;
  pluginLocked?: boolean;
  t: (key: string) => string;
  onEdit: (update: (draft: Definition) => void) => void;
  selectDirectory?: (current: string, onSelect: (path: string) => void) => void;
  onFlower?: () => void;
};

export function AutomationWorkflowSettings(props: AutomationWorkflowSettingsProps) {
  const modelLabel = createMemo(() =>
    props.models.find((model) => model.id === props.definition.model)?.label
      || props.definition.model
      || props.t("model"),
  );
  const modelItems = createMemo(() => {
    const items = props.models.map((model) => ({
      id: model.id,
      label: model.label || model.id,
    }));
    if (props.definition.model && !items.some((model) => model.id === props.definition.model)) {
      items.unshift({ id: props.definition.model, label: props.definition.model });
    }
    return items;
  });

  return (
    <div class="automation-workflow-settings">
      <header class="automation-workflow-settings-header">
        <h2>{props.definition.title}</h2>
        <Show when={props.onFlower}>
          <Button
            variant="ghost"
            size="sm"
            class="automation-settings-flower"
            disabled={!props.canWrite || props.pluginLocked}
            onClick={() => props.onFlower?.()}
          >
            <FlowerIcon size={16} />
            {props.t("flower")}
          </Button>
        </Show>
      </header>

      <label class="automation-settings-goal">
        <span>{props.t("goal")}</span>
        <textarea
          aria-label={props.t("goal")}
          value={props.definition.goal}
          rows={3}
          disabled={!props.canWrite || props.pluginLocked}
          onInput={(event) => {
            const value = event.currentTarget.value;
            props.onEdit((draft) => { draft.goal = value; });
          }}
        />
      </label>

      <div class="automation-settings-properties">
        <div class="automation-settings-property">
          <span class="automation-settings-property-label">
            <Cpu size={15} aria-hidden="true" />
            {props.t("model")}
          </span>
          <Dropdown
            disabled={!props.canWrite || modelItems().length === 0}
            triggerAriaLabel={props.t("model")}
            triggerClass="automation-settings-model"
            trigger={<><span title={modelLabel()}>{modelLabel()}</span><ChevronDown size={13} aria-hidden="true" /></>}
            items={modelItems}
            value={props.definition.model}
            align="end"
            onSelect={(id) => props.onEdit((draft) => { draft.model = id; })}
          />
        </div>

        <div class="automation-settings-property automation-settings-directory-property">
          <span class="automation-settings-property-label">
            <FolderOpen size={15} aria-hidden="true" />
            {props.t("directory")}
          </span>
          <div class="automation-settings-directory">
            <input
              type="text"
              aria-label={props.t("directory")}
              title={props.definition.working_directory}
              value={props.definition.working_directory}
              spellcheck={false}
              autocomplete="off"
              disabled={!props.canWrite}
              onInput={(event) => {
                const value = event.currentTarget.value;
                props.onEdit((draft) => { draft.working_directory = value; });
              }}
            />
            <Show when={props.selectDirectory}>
              <Button
                variant="ghost"
                size="icon"
                class="automation-settings-browse"
                aria-label={props.t("directory")}
                title={props.t("directory")}
                disabled={!props.canWrite}
                onClick={() => props.selectDirectory?.(
                  props.definition.working_directory,
                  (path) => props.onEdit((draft) => { draft.working_directory = path; }),
                )}
              >
                <FolderOpen size={15} aria-hidden="true" />
              </Button>
            </Show>
          </div>
        </div>
      </div>

      <Show when={props.definition.format === 2}>
        <label class="automation-control-input"><span>{props.t("flow.outputDirectory")}</span><div class="automation-settings-directory"><input value={props.definition.output_directory ?? ""} disabled={!props.canWrite} onInput={event => props.onEdit(draft => { draft.output_directory = event.currentTarget.value; })} /><Button variant="ghost" size="icon" aria-label={props.t("flow.outputDirectory")} disabled={!props.canWrite || !props.selectDirectory} onClick={() => props.selectDirectory?.(props.definition.output_directory || props.definition.working_directory, path => props.onEdit(draft => { draft.output_directory = path; }))}><FolderOpen size={15} /></Button></div></label>
        <AutomationReferences values={props.definition.references ?? []} disabled={!props.canWrite} t={props.t} onChange={references => props.onEdit(draft => { draft.references = references; })} />
      </Show>
      <details class="automation-settings-advanced">
        <summary><span>{props.t("advanced")}</span><ChevronDown size={14} aria-hidden="true" /></summary>
        <div class="automation-settings-limits">
          <label class="automation-settings-limit">
            <span><Gauge size={15} aria-hidden="true" />{props.t("concurrency")}</span>
            <input
              type="number"
              min={1}
              max={16}
              aria-label={props.t("concurrency")}
              value={props.definition.max_concurrent}
              disabled={!props.canWrite || props.pluginLocked}
              onInput={(event) => {
                const value = event.currentTarget.valueAsNumber;
                props.onEdit((draft) => { draft.max_concurrent = value; });
              }}
            />
          </label>
          <label class="automation-settings-limit">
            <span><Timer size={15} aria-hidden="true" />{props.t("timeout")}</span>
            <input
              type="number"
              min={1}
              max={86400}
              aria-label={props.t("timeout")}
              value={props.definition.timeout_seconds}
              disabled={!props.canWrite || props.pluginLocked}
              onInput={(event) => {
                const value = event.currentTarget.valueAsNumber;
                props.onEdit((draft) => { draft.timeout_seconds = value; });
              }}
            />
          </label>
          <Checkbox
            label={props.t("partial")}
            size="sm"
            checked={props.definition.allow_partial}
            disabled={!props.canWrite || props.pluginLocked}
            onChange={(checked) => props.onEdit((draft) => { draft.allow_partial = checked; })}
          />
        </div>
      </details>
    </div>
  );
}
