import { For, Show, createSignal } from "solid-js";
import { Button, Dialog, Dropdown } from "@floegence/floe-webapp-core/ui";
import { FileText, Folder, Link2, Plus, ChevronDown } from "lucide-solid";
import {
  FlowerComposerContextReference,
  FlowerComposerContextReferences,
} from "../../../../../flower_ui/src/composer/FlowerComposerContextReferences";
import { useI18n } from "../i18n";
import { referenceFromText, type FlowReference } from "./api";

export function AutomationReferences(props: {
  values: FlowReference[];
  disabled?: boolean;
  t: (key: string) => string;
  onChange: (values: FlowReference[]) => void;
}) {
  const i18n = useI18n();
  const [editing, setEditing] = createSignal<FlowReference>();
  const update = (patch: Partial<FlowReference>) =>
    setEditing((value) => value && { ...value, ...patch });
  const icon = (kind: string) =>
    kind === "url" ? (
      <Link2 size={14} />
    ) : kind === "directory" ? (
      <Folder size={14} />
    ) : (
      <FileText size={14} />
    );
  const insert = (raw: string) => {
    const value = referenceFromText(raw);
    if (value && props.values.length < 32) {
      props.onChange([...props.values, value]);
      return true;
    }
    return false;
  };
  return (
    <section
      class="automation-references"
      aria-label={props.t("flow.dropReference")}
      tabindex={props.disabled ? undefined : 0}
      onPaste={(event) => {
        if (
          props.disabled ||
          event.target instanceof HTMLInputElement ||
          event.target instanceof HTMLTextAreaElement
        )
          return;
        if (insert(event.clipboardData?.getData("text/plain") ?? ""))
          event.preventDefault();
      }}
      onDragOver={(event) => {
        if (
          !props.disabled &&
          event.dataTransfer?.types.some((type) =>
            ["text/plain", "text/uri-list"].includes(type),
          )
        ) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(event) => {
        if (props.disabled) return;
        if (
          insert(
            event.dataTransfer?.getData("text/uri-list") ||
              event.dataTransfer?.getData("text/plain") ||
              "",
          )
        ) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <div class="automation-property-label">
        <span>{props.t("flow.references")}</span>
        <Button
          variant="ghost"
          size="icon"
          disabled={props.disabled}
          aria-label={props.t("flow.addReference")}
          onClick={() =>
            setEditing({
              id: crypto.randomUUID(),
              kind: "text",
              label: "",
              value: "",
              mode: "fixed",
            })
          }
        >
          <Plus size={14} />
        </Button>
      </div>
      <FlowerComposerContextReferences label={props.t("flow.references")}>
        <For each={props.values}>
          {(value) => (
            <FlowerComposerContextReference
              label={value.label}
              title={value.value}
              icon={icon(value.kind)}
              onPreview={() => setEditing({ ...value })}
              onRemove={
                props.disabled
                  ? undefined
                  : () =>
                      props.onChange(
                        props.values.filter((ref) => ref.id !== value.id),
                      )
              }
              removeLabel={props.t("remove")}
            />
          )}
        </For>
      </FlowerComposerContextReferences>
      <Dialog
        open={!!editing()}
        onOpenChange={(open) => {
          if (!open) setEditing(undefined);
        }}
        title={props.t("flow.references")}
      >
        <div class="automation-reference-editor">
          <Dropdown
            triggerAriaLabel={props.t("kind")}
            trigger={
              <>
                {icon(editing()?.kind ?? "text")}
                <span>{props.t(`flow.${editing()?.kind ?? "text"}`)}</span>
                <ChevronDown size={13} />
              </>
            }
            items={["text", "file", "directory", "url"].map((kind) => ({
              id: kind,
              label: props.t(`flow.${kind}`),
            }))}
            disabled={props.disabled}
            onSelect={(kind) =>
              update({
                kind: kind as FlowReference["kind"],
                mode: kind === "directory" ? "latest" : "fixed",
              })
            }
          />
          <label>
            <span>{props.t("flow.label")}</span>
            <input
              autofocus
              disabled={props.disabled}
              value={editing()?.label ?? ""}
              onInput={(event) => update({ label: event.currentTarget.value })}
            />
          </label>
          <label>
            <span>{props.t("flow.referenceValue")}</span>
            <textarea
              rows={5}
              disabled={props.disabled}
              value={editing()?.value ?? ""}
              onInput={(event) => update({ value: event.currentTarget.value })}
            />
          </label>
          <Show when={editing()?.kind === "file"}>
            <Dropdown
              triggerAriaLabel={props.t("flow.fixed")}
              trigger={
                <>
                  {props.t(`flow.${editing()?.mode ?? "fixed"}`)}
                  <ChevronDown size={13} />
                </>
              }
              items={["fixed", "latest"].map((mode) => ({
                id: mode,
                label: props.t(`flow.${mode}`),
              }))}
              disabled={props.disabled}
              onSelect={(mode) =>
                update({ mode: mode as FlowReference["mode"] })
              }
            />
          </Show>
          <footer>
            <Button variant="ghost" onClick={() => setEditing(undefined)}>
              {props.t("close")}
            </Button>
            <Show when={!props.disabled}>
              <Button
                disabled={!editing()?.label.trim() || !editing()?.value.trim()}
                onClick={() => {
                  const value = editing()!;
                  props.onChange([
                    ...props.values.filter((ref) => ref.id !== value.id),
                    value,
                  ]);
                  setEditing(undefined);
                }}
              >
                {i18n.t("common.actions.save")}
              </Button>
            </Show>
          </footer>
        </div>
      </Dialog>
    </section>
  );
}
