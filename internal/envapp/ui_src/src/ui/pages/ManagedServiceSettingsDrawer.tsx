import { SettingsSelect } from './settings/SettingsSelect';
import { createStore, reconcile } from 'solid-js/store';
import { SettingsDisclosure } from './settings/SettingsPrimitives';
import { HostedSettingsPanel, useSettingsPanelHost } from '../../../../../settings_ui/src/SettingsPanelHost';
import './managed-service-settings.css';
import { secureRandomUUID } from '@floegence/floe-webapp-core';
import {
  batch,
  untrack,
  ErrorBoundary,
  For,
  Index,
  Show,
  Suspense,
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  lazy,
  on,
  onCleanup,
} from "solid-js";
import type { CodeEditorProps } from "@floegence/floe-webapp-core/editor";
import { cn, useNotification } from "@floegence/floe-webapp-core";
import {
  AlertTriangle,
  FolderOpen,
  Lock,
  Plus,
  Refresh,
  Trash,
} from "@floegence/floe-webapp-core/icons";
import {
  Button,
  Checkbox,
  DirectoryPicker,
  Input,
  Textarea,
  Tabs,
} from "@floegence/floe-webapp-core/ui";

import { useEnvFilesystemPicker } from '../services/filesystemPicker';
import { EnvAppDrawer } from "../primitives/EnvAppDrawer";
import { fetchLocalApiJSON } from "../services/localApi";
import { useI18n, type EnvAppTranslationKey } from "../i18n";
import { ManagedServiceShapingOrb } from "./ManagedServiceShapingOrb";

const CodeEditor = lazy(async () => {
  const module = await import("@floegence/floe-webapp-core/editor");
  return { default: module.CodeEditor };
});

type AccessMode = "unified_proxy" | "desktop_loopback";
type EnvironmentSetting = {
  name: string;
  value?: string;
  secret?: boolean;
  has_value?: boolean;
  clear?: boolean;
};
type MountSetting = {
  resource_id: string;
  type: "workspace" | "bind" | "volume" | "tmpfs";
  source?: string;
  target: string;
  read_only?: boolean;
  tmpfs_options?: string[];
};
type PortSetting = {
  resource_id: string;
  container_port: number;
  host_port?: number;
  host_ip?: string;
  protocol?: "tcp" | "udp";
};
type DeviceSetting = {
  resource_id: string;
  host_path: string;
  container_path: string;
  permissions?: string;
};

type ContainerSettings = {
  entrypoint?: string;
  command?: string[];
  environment?: EnvironmentSetting[];
  labels?: Record<string, string>;
  restart_policy?: string;
  network_mode?: string;
  pid_mode?: string;
  ipc_mode?: string;
  ports?: PortSetting[];
  mounts?: MountSetting[];
  cpus?: number;
  memory_bytes?: number;
  pids_limit?: number;
  shm_size_bytes?: number;
  cap_add?: string[];
  cap_drop?: string[];
  devices?: DeviceSetting[];
  privileged?: boolean;
  read_only_root: boolean;
  security_opts?: string[];
  user?: string;
};

type HostSettings = {
  install_script?: string;
  start_script: string;
  stop_script?: string;
  uninstall_script?: string;
};
type RuntimeSettings = {
  container?: ContainerSettings;
  compose?: Record<string, ContainerSettings>;
  host?: HostSettings;
};
type SourceVersion = {sha256:string;revision:number;repository:string;commit_sha:string};
type SettingsView = {
  source_version?: SourceVersion;
  available_source_version?: SourceVersion;
  source_review_required?: boolean;
  selected_source_sha256?: string;
  source_notices?: Array<{id:string;revision:number;acknowledgement_required:boolean;title?:string;description?:string}>;
  source_localizations?: Record<string,{notices?:Record<string,{title:string;description:string}>}>;
  source_default_locale?: string;
  accepted_notice_revisions?: Record<string,number>;
  management_state?: string;
  parameter_definitions?: Array<{name:string;label?:string;description?:string;type:string;required?:boolean;default?:string}>;
  configured_secret_parameters?: string[];
  secret_parameters?: Record<string,string>;
  service_id: string;
  name: string;
  description?: string;
  access_mode: AccessMode;
  deployment: "host" | "container" | "compose";
  template_source: "builtin" | "custom" | "git";
  observed_state: string;
  configuration_revision: number;
  configuration_sha256: string;
  parameters?: Record<string, string>;
  runtime: RuntimeSettings;
  locked?: Array<{ path: string; reason: string; duplicate_to_edit?: boolean }>;
};

export type ManagedServiceReconfigureDraft = {
  template_source_sha256?: string;
  accepted_notice_revisions?: Record<string,number>;
  secret_parameters?: Record<string,string>;
  configuration_revision: number;
  parameters: Record<string, string>;
  runtime: RuntimeSettings;
};
type ReconfigurePlan = {
  configuration_revision: number;
  plan_digest: string;
  changed_sections: string[];
  risks?: Array<{
    id: string;
    title: string;
    description: string;
    requires_admin: boolean;
  }>;
  requires_rebuild: boolean;
};

type SectionID =
  | "general"
  | "parameters"
  | "environment"
  | "storage"
  | "resources"
  | "network"
  | "security"
  | "lifecycle";
const sections: SectionID[] = [
  "general",
  "parameters",
  "environment",
  "storage",
  "resources",
  "network",
  "security",
  "lifecycle",
];

// Both reset and the unsaved summary use this ownership table. Compose
// services share template parameters but own their runtime fields separately.
const containerFields = {
  parameters: ['entrypoint', 'command', 'restart_policy', 'labels'],
  environment: ['environment'],
  storage: ['mounts'],
  resources: ['cpus', 'memory_bytes', 'pids_limit', 'shm_size_bytes'],
  network: ['network_mode', 'pid_mode', 'ipc_mode', 'ports'],
  security: ['privileged', 'read_only_root', 'user', 'cap_add', 'cap_drop', 'security_opts', 'devices'],
} satisfies Record<Exclude<SectionID, 'general' | 'lifecycle'>, (keyof ContainerSettings)[]>;

type DirtySection = { section: SectionID | 'source'; service?: string };

function runtimeSections(original: SettingsView, current: SettingsView): DirtySection[] {
  const changed: DirtySection[] = [];
  if (current.selected_source_sha256) changed.push({ section: 'source' });
  const parametersChanged = stable(original.parameters ?? {}) !== stable(current.parameters ?? {}) ||
    stable(original.secret_parameters ?? {}) !== stable(current.secret_parameters ?? {});
  if (stable(original.runtime.host) !== stable(current.runtime.host)) changed.push({ section: 'lifecycle' });
  const compare = (baseline: ContainerSettings | undefined, draft: ContainerSettings, service?: string) => {
    for (const section of Object.keys(containerFields) as (keyof typeof containerFields)[]) {
      if (containerFields[section].some(field => stable(baseline?.[field]) !== stable(draft[field]))) {
        changed.push({ section, service });
      }
    }
  };
  if (current.runtime.container) compare(original.runtime.container, current.runtime.container);
  for (const [name, container] of Object.entries(current.runtime.compose ?? {})) {
    compare(original.runtime.compose?.[name], container, name);
  }
  if (parametersChanged && !changed.some(item => item.section === 'parameters' && !item.service)) {
    changed.push({ section: 'parameters' });
  }
  return changed;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stable(value: unknown): string {
  return JSON.stringify(value);
}

function lines(value: string[] | undefined): string {
  return (value ?? []).join("\n");
}

function splitLines(value: string): string[] {
  return value
    .split(/\r?\n/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

const memoryUnits = { MiB: 2 ** 20, GiB: 2 ** 30, B: 1 };
type MemoryUnit = keyof typeof memoryUnits;

function ResourceLimit(props: {
  label: string;
  serviceID: string;
  value?: number;
  memory?: boolean;
  step?: string;
  readOnly: boolean;
  text: (key: string, values?: Record<string, string>) => string;
  onInput: (value: number) => void;
}) {
  const id = createUniqueId();
  const initial = props.value ?? 0;
  // Prefer whole binary units, falling back to bytes for non-aligned limits.
  // Switching units only changes presentation. Never round the server value.
  const defaultUnit = initial && initial % memoryUnits.GiB === 0 ? 'GiB' : initial % memoryUnits.MiB === 0 ? 'MiB' : 'B';
  const [unit, setUnit] = createSignal<MemoryUnit>(defaultUnit);
  const scale = () => props.memory ? memoryUnits[unit()] : 1;
  const displayValue = () => props.value ? String(props.value / scale()) : '';
  const [invalid, setInvalid] = createSignal(false);
  return (
    <div class="managed-settings-field managed-settings-limit">
      <label for={id}>{props.label}</label>
      <div class="managed-settings-limit-controls">
        <Input id={id} type="number" min={0} step={props.memory ? 'any' : props.step ?? '1'}
          value={displayValue()} readOnly={props.readOnly} placeholder={props.text('engineDefault')}
          aria-invalid={invalid() || undefined} class="h-8 min-w-0 font-mono text-xs"
          onInput={event => {
            const input = event.currentTarget;
            const next = input.valueAsNumber * scale();
            const valid = Number.isFinite(next) && next >= 0 && (props.step !== undefined || Number.isSafeInteger(next));
            setInvalid(!valid && (input.value !== '' || input.validity.badInput));
            if (valid && next !== (props.value ?? 0)) props.onInput(next);
          }}
          onBlur={event => {
            event.currentTarget.value = displayValue();
            setInvalid(false);
          }} />
        <Show when={props.memory}>
          <SettingsSelect section="services" resource={props.serviceID} class="managed-settings-unit"
            ariaLabel={props.text('memoryUnit', { name: props.label })} value={unit()} disabled={props.readOnly}
            options={Object.keys(memoryUnits).map(value => ({ value, label: value }))}
            onChange={value => setUnit(value as MemoryUnit)} />
        </Show>
      </div>
      <Show when={props.value && !props.readOnly}>
        <Button size="sm" variant="ghost" class="managed-settings-default" aria-label={`${props.text('useDefault')} · ${props.label}`}
          onClick={() => props.onInput(0)}>{props.text('useDefault')}</Button>
      </Show>
    </div>
  );
}

function TextListField(props: {
  label: string;
  value?: string[];
  placeholder?: string;
  disabled?: boolean;
  onInput: (value: string[]) => void;
}) {
  return (
    <label class="managed-settings-field">
      <span class="mb-1 block text-[11px] font-medium text-muted-foreground">
        {props.label}
      </span>
      <Textarea
        rows={3}
        value={lines(props.value)}
        placeholder={props.placeholder}
        readOnly={props.disabled}
        onInput={(event) =>
          props.onInput(splitLines(event.currentTarget.value))
        }
        class="font-mono text-xs"
      />
    </label>
  );
}

function ServiceLabelFields(props: {
  value: Record<string, string>;
  readOnly: boolean;
  onChange: (value: Record<string, string>) => void;
  text: (key: string, values?: Record<string, string | number>) => string;
}) {
  const [keys, setKeys] = createSignal<string[]>([]);
  // IMPORTANT: Names are editable keys, never DOM identities. Retain row order
  // independently of object insertion order; values have one draft owner.
  createEffect(() => {
    const next = Object.keys(props.value), previous = untrack(keys);
    setKeys([...previous.filter(key => next.includes(key)), ...next.filter(key => !previous.includes(key))]);
  });
  const rename = (index: number, name: string) => {
    const previous = keys()[index];
    if (previous === name || Object.hasOwn(props.value, name)) return;
    batch(() => {
      setKeys(current => current.map((key, position) => position === index ? name : key));
      props.onChange(Object.fromEntries(keys().map(key => [key, props.value[key === name ? previous : key]])));
    });
  };
  return <div>
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <h4 class="text-xs font-semibold">{props.text('labels')}</h4>
      <Button size="sm" variant="outline" disabled={props.readOnly || Object.hasOwn(props.value, '')}
        onClick={() => props.onChange({ ...props.value, '': '' })}><Plus class="size-3.5" />{props.text('addLabel')}</Button>
    </div>
    <div class="space-y-2"><Index each={keys()}>{(key, index) => <div class="managed-settings-entry managed-settings-entry--pair">
      <label class="managed-settings-entry-field"><span>{props.text('name')}</span>
        <Input class="font-mono text-xs" readOnly={props.readOnly} value={key()} placeholder="com.example.role"
          onInput={event => {
            rename(index, event.currentTarget.value);
            if (event.currentTarget.value !== keys()[index]) event.currentTarget.value = keys()[index];
          }} />
      </label>
      <label class="managed-settings-entry-field"><span>{props.text('labelValue')}</span>
        <Input class="font-mono text-xs" readOnly={props.readOnly} value={props.value[key()]} placeholder={props.text('labelValue')}
          onInput={event => props.onChange({ ...props.value, [key()]: event.currentTarget.value })} />
      </label>
      <Button size="icon" variant="ghost" disabled={props.readOnly}
        aria-label={props.text('removeItem', { name: key() || `${props.text('labels')} ${index + 1}` })}
        onClick={() => { const next = { ...props.value }; delete next[key()]; props.onChange(next); }}><Trash class="size-3.5" /></Button>
    </div>}</Index></div>
  </div>;
}

export function ManagedServiceSettingsDrawer(props: {
  open: boolean;
  embedded?: boolean;
  refreshRevision?: number;
  serviceID: string;
  serviceName: string;
  canManage: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
  onRequestStop: () => void | Promise<void>;
  onDuplicateTemplate: () => void;
  onEditTemplate?: () => void;
  onApply: (request: {
    draft: ManagedServiceReconfigureDraft;
    plan_digest: string;
    accepted_risk_ids: string[];
  }) => Promise<void>;
}) {
  const i18n = useI18n();
  const notify = useNotification();
  const settingText = (key: string, values?: Record<string, string | number>) =>
    i18n.t(
      `webServices.managed.settings.${key}` as EnvAppTranslationKey,
      values,
    );
  const settingsHost = useSettingsPanelHost();
  const embedded = () => props.embedded || !!settingsHost;
  const sectionDOMID = createUniqueId();
  const sectionTitle = (id: SectionID) => settingText(`section.${id}`);
  const [loaded, setLoaded] = createSignal<SettingsView | null>(null);
  const [draftStore, setDraftStore] = createStore<{ value: SettingsView | null }>({ value: null });
  const draft = () => draftStore.value;
  // IMPORTANT: Draft edits must preserve DOM and field identity while typing.
  // Reconcile resource IDs in place; never key an editor on cloned snapshots.
  const setDraft = (next: SettingsView | null | ((current: SettingsView | null) => SettingsView | null)) => {
    const value = typeof next === 'function' ? next(draft()) : next;
    setDraftStore('value', reconcile(value, { key: 'resource_id' }));
  };
  const [section, setSection] = createSignal<SectionID>("general");
  const [composeService, setComposeService] = createSignal("");
  const [sourceBaseline, setSourceBaseline] = createSignal<SettingsView>();
  const [stopping, setStopping] = createSignal(false);
  const [stopRequested, setStopRequested] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [readConfirmed, setReadConfirmed] = createSignal(false);
  const [savingMetadata, setSavingMetadata] = createSignal(false);
  const [applying, setApplying] = createSignal(false);
  const [error, setError] = createSignal("");
  const [plan, setPlan] = createSignal<ReconfigurePlan | null>(null);
  const [acceptedRisks, setAcceptedRisks] = createSignal<
    Record<string, boolean>
  >({});
  const [pickerOpen, setPickerOpen] = createSignal(false);
  const [pickerTarget, setPickerTarget] = createSignal<{
    service?: string;
    resourceID: string;
  } | null>(null);
  const [scriptName, setScriptName] =
    createSignal<keyof HostSettings>("start_script");

  const picker = useEnvFilesystemPicker();
  createEffect(() => { if (!props.open || !props.canManage || !readConfirmed()) setPickerOpen(false); });

  let readGeneration = 0;
  let openingGeneration = 0;
  const openingIdentity = createMemo(() => JSON.stringify([props.open, props.serviceID]));
  createEffect(on(openingIdentity, () => { openingGeneration++; }));
  let ownerService: string | undefined;
  let disposed = false;
  let appliedNeedsReload = false;
  let metadataSaveOwner: object | undefined;
  let metadataVersion = 0;
  onCleanup(() => { disposed = true; readGeneration++; });
  const load = async () => {
    if (!props.open || !props.serviceID) return;
    const generation = ++readGeneration;
    const metadataAtRead = metadataVersion;
    const serviceID = props.serviceID;
    setLoading(true);
    setReadConfirmed(false);
    setError("");
    try {
      let value = await fetchLocalApiJSON<SettingsView>(
        `/_redeven_proxy/api/managed-web-services/${encodeURIComponent(props.serviceID)}/settings`,
        { method: "GET" },
      );
      if (generation !== readGeneration || serviceID !== props.serviceID || !props.open) return;
      // A GET begun before a confirmed PATCH cannot restore older details.
      const saved = loaded();
      if (metadataAtRead !== metadataVersion && saved) value = { ...value, name: saved.name, description: saved.description, access_mode: saved.access_mode };
      setReadConfirmed(true);
      setPlan(null); setAcceptedRisks({});
      if (!appliedNeedsReload && (savingMetadata() || metadataDirty() || runtimeDirty())) {
        const authority = { management_state: value.management_state, observed_state: value.observed_state, locked: value.locked };
        setLoaded(current => current ? { ...current, ...authority } : current);
        setDraft(current => current ? { ...current, ...authority } : current);
        return;
      }
      // Runtime apply never submits metadata; keep independent details edits.
      const metadata = appliedNeedsReload && metadataDirty() && draft()
        ? { name: draft()!.name, description: draft()!.description, access_mode: draft()!.access_mode }
        : undefined;
      appliedNeedsReload = false;
      setSourceBaseline(undefined);
      setStopRequested(false);
      setLoaded(clone(value));
      setDraft({ ...clone(value), ...metadata });
      setComposeService(
        Object.keys(value.runtime.compose ?? {}).sort()[0] ?? "",
      );
      setPlan(null);
      setAcceptedRisks({});
    } catch (reason) {
      if (generation === readGeneration) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (generation === readGeneration) setLoading(false);
    }
  };

  const readIdentity = createMemo(() => JSON.stringify([props.open, props.serviceID, props.refreshRevision]));
  createEffect(on(readIdentity, () => {
    const open = props.open, serviceID = props.serviceID;
    readGeneration++;
    setLoading(false);
    setReadConfirmed(false);
    if (serviceID !== ownerService) {
      metadataSaveOwner = undefined; setSavingMetadata(false);
      setStopRequested(false); setStopping(false); setSourceBaseline(undefined); setSection('general');
      ownerService = serviceID; appliedNeedsReload = false; setApplying(false);
      setLoaded(null); setDraft(null); setPlan(null); setAcceptedRisks({}); setError("");
    }
    if (open) void load();
  }));

  const runtimeDraft = createMemo<ManagedServiceReconfigureDraft | null>(() => {
    const value = draft();
    if (!value) return null;
    return {
      template_source_sha256: value.selected_source_sha256,
      accepted_notice_revisions: value.accepted_notice_revisions,
      configuration_revision: value.configuration_revision,
      parameters: clone(value.parameters ?? {}),
      secret_parameters: clone(value.secret_parameters ?? {}),
      runtime: clone(value.runtime),
    };
  });
  const metadataDirty = () =>
    Boolean(
      loaded() &&
        draft() &&
        (loaded()!.name !== draft()!.name ||
          (loaded()!.description ?? "") !== (draft()!.description ?? "") ||
          loaded()!.access_mode !== draft()!.access_mode),
    );
  const changedRuntime = createMemo(() => {
    const baseline = sourceBaseline() ?? loaded();
    const value = draft();
    return baseline && value ? runtimeSections(baseline, value) : [];
  });
  const runtimeDirty = () => changedRuntime().length > 0;
  const pendingSections = createMemo<DirtySection[]>(() => metadataDirty()
    ? [{ section: 'general' }, ...changedRuntime()]
    : changedRuntime());
  const dirtyCount = () => pendingSections().length;
  const currentDirty = () => pendingSections().some(item => item.section === section() && (!item.service || item.service === composeService()));
  const changeLabel = (item: DirtySection) => {
    if (item.section === 'source') return i18n.t('webServices.market.sourceVersion');
    const label = sectionTitle(item.section);
    return item.service ? `${item.service} · ${label}` : label;
  };
  const canEdit = () => props.open && props.canManage && readConfirmed() && !loading() && !applying() && !stopping();
  const canEditDetails = () => canEdit() && !['detached', 'uninstalled'].includes(draft()?.management_state ?? '');
  const invalidName = () => !!draft() && !draft()?.name.trim();
  const canSaveDetails = () => canEditDetails() && metadataDirty() && !savingMetadata() && !invalidName();
  const stopped = () => ["stopped", "missing"].includes(draft()?.observed_state ?? "") || ["detached","uninstalled"].includes(draft()?.management_state ?? "");
  const runtimeConfigurationEditable = () =>
    ["host", "container", "compose"].includes(draft()?.deployment ?? "");
  const currentContainer = (): ContainerSettings | null => {
    const value = draft();
    if (!value) return null;
    if (value.deployment === "container")
      return value.runtime.container ?? null;
    if (value.deployment === "compose")
      return value.runtime.compose?.[composeService()] ?? null;
    return null;
  };
  const loadedContainer = (): ContainerSettings | null => {
    const value = sourceBaseline() ?? loaded();
    if (!value) return null;
    if (value.deployment === "container")
      return value.runtime.container ?? null;
    if (value.deployment === "compose")
      return value.runtime.compose?.[composeService()] ?? null;
    return null;
  };
  const managedMountLocked = (resourceID: string) =>
    Boolean(
      loadedContainer()?.mounts?.some(
        (mount) =>
          mount.resource_id === resourceID &&
          (mount.type === "volume" || mount.type === "workspace"),
      ),
    );
  const updateContainer = (mutate: (value: ContainerSettings) => void) => {
    if (!canEdit()) return;
    const next = clone(draft());
    if (!next) return;
    const value =
      next.deployment === "container"
        ? next.runtime.container
        : next.runtime.compose?.[composeService()];
    if (!value) return;
    mutate(value);
    setDraft(next);
    setPlan(null);
    setAcceptedRisks({});
  };
  // IMPORTANT: The published CodeEditor is read-only by default. Script editing
  // must explicitly follow the same confirmed authority as configuration apply.
  const canEditScripts = createMemo(() => canEdit() && draft()?.template_source !== "builtin");

  const updateDraft = (
    mutate: (value: SettingsView) => void,
    runtime = true,
  ) => {
    if (runtime ? !canEdit() : !canEditDetails()) return;
    const next = clone(draft());
    if (!next) return;
    mutate(next);
    setDraft(next);
    if (runtime) {
      setPlan(null);
      setAcceptedRisks({});
    }
  };

  const saveMetadata = async () => {
    // IMPORTANT: A stable reactive store is not a submission snapshot. Capture
    // immutable bytes so late acknowledgments cannot overwrite newer edits.
    const value = clone(draft());
    if (!value || !canSaveDetails()) return;
    // IMPORTANT: The admitted PATCH belongs to this service owner, not its
    // visible category. Navigation cannot unlock a duplicate write or lose its
    // settlement; a replacement owner cannot adopt the old result.
    const owner = {};
    metadataSaveOwner = owner;
    const ownsSave = () => !disposed && metadataSaveOwner === owner;
    setSavingMetadata(true);
    setError("");
    try {
      const updated = await fetchLocalApiJSON<SettingsView>(
        `/_redeven_proxy/api/managed-web-services/${encodeURIComponent(props.serviceID)}/settings`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: value.name.trim(),
            description: (value.description ?? "").trim(),
            access_mode: value.access_mode,
          }),
        },
      );
      if (!ownsSave()) return;
      metadataVersion++;
      setLoaded((current) =>
        current
          ? {
              ...current,
              name: updated.name,
              description: updated.description,
              access_mode: updated.access_mode,
            }
          : current,
      );
      setDraft((current) =>
        current
          ? {
              ...current,
              // Preserve edits made after submission, independently per field.
              name: current.name === value.name ? updated.name : current.name,
              description: current.description === value.description ? updated.description : current.description,
              access_mode: current.access_mode === value.access_mode ? updated.access_mode : current.access_mode,
            }
          : current,
      );
      props.onChanged();
      notify.success(settingText("savedTitle"), settingText("detailsSaved"));
    } catch (reason) {
      if (ownsSave()) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (ownsSave()) { metadataSaveOwner = undefined; setSavingMetadata(false); }
    }
  };

  const reviewSource = async () => {
    const source = loaded()?.available_source_version;
    if (!source || !canEdit() || runtimeDirty()) return;
    const generation = readGeneration;
    setLoading(true); setError('');
    try {
      const next = await fetchLocalApiJSON<SettingsView>(`/_redeven_proxy/api/managed-web-services/${encodeURIComponent(props.serviceID)}/settings?template_source_sha256=${encodeURIComponent(source.sha256)}`, {method:'GET'});
      if (generation !== readGeneration || !props.open) return;
      setSourceBaseline(clone(next));
      setComposeService(Object.keys(next.runtime.compose ?? {}).sort()[0] ?? '');
      setDraft(current => ({...next, name:current?.name ?? next.name, description:current?.description ?? next.description, access_mode:current?.access_mode ?? next.access_mode,selected_source_sha256:source.sha256,accepted_notice_revisions:{}}));
      setPlan(null); setAcceptedRisks({});
    } catch (reason) { if (generation === readGeneration) setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { if (generation === readGeneration) setLoading(false); }
  };
  const sourceNoticeText = (notice: NonNullable<SettingsView['source_notices']>[number], field:'title'|'description') => {
    const value = draft();
    return value?.source_localizations?.[i18n.locale()]?.notices?.[notice.id]?.[field] ?? value?.source_localizations?.[value.source_default_locale ?? 'en-US']?.notices?.[notice.id]?.[field] ?? notice[field] ?? notice.id;
  };
  const preflight = async () => {
    const value = runtimeDraft();
    if (!value || !runtimeDirty() || !canEdit() || !stopped()) return;
    const generation = readGeneration;
    const serviceID = props.serviceID;
    setApplying(true);
    setError("");
    try {
      const next = await fetchLocalApiJSON<ReconfigurePlan>(
        `/_redeven_proxy/api/managed-web-services/${encodeURIComponent(props.serviceID)}/reconfigure/preflight`,
        { method: "POST", body: JSON.stringify(value) },
      );
      if (generation !== readGeneration) return;
      setPlan(next);
      setAcceptedRisks({});
    } catch (reason) {
      if (generation === readGeneration) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      // IMPORTANT: Navigation invalidates a plan, not its pending-operation
      // settlement. A retained editor must become usable when it completes.
      if (!disposed && serviceID === props.serviceID) setApplying(false);
    }
  };

  const apply = async () => {
    const value = runtimeDraft();
    const checked = plan();
    if (!value || !checked || !canEdit() || !stopped()) return;
    if ((checked.risks ?? []).some((risk) => !acceptedRisks()[risk.id])) return;
    const generation = readGeneration;
    const opening = openingGeneration;
    const serviceID = props.serviceID;
    setApplying(true);
    setError("");
    try {
      await props.onApply({
        draft: value,
        plan_digest: checked.plan_digest,
        accepted_risk_ids: (checked.risks ?? []).map((risk) => risk.id),
      });
      if (disposed || serviceID !== props.serviceID) return;
      // IMPORTANT: Confirmed apply retires its draft even if the user changed
      // category while waiting. The next read must adopt the new revision.
      appliedNeedsReload = true;
      setPlan(null); setAcceptedRisks({}); setReadConfirmed(false);
      const closeCurrent = props.open && opening === openingGeneration;
      props.onChanged();
      if (closeCurrent) props.onOpenChange(false);
      else if (props.open) void load();
    } catch (reason) {
      if (generation === readGeneration) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (!disposed && serviceID === props.serviceID) setApplying(false);
    }
  };

  const resetSection = () => {
    const active = section();
    const original = active === 'general' ? loaded() : sourceBaseline() ?? loaded();
    if (!original || !currentDirty() || savingMetadata()) return;
    const baseline = clone(original);
    updateDraft(value => {
      if (active === 'general') {
        value.name = baseline.name;
        value.description = baseline.description;
        value.access_mode = baseline.access_mode;
        return;
      }
      if (active === 'lifecycle') {
        value.runtime.host = baseline.runtime.host;
        return;
      }
      if (active === 'parameters') {
        value.parameters = baseline.parameters;
        value.secret_parameters = baseline.secret_parameters;
      }
      const container = value.runtime.container ?? value.runtime.compose?.[composeService()];
      const previous = baseline.runtime.container ?? baseline.runtime.compose?.[composeService()];
      if (!container || !previous) return;
      for (const field of containerFields[active]) {
        if (Object.hasOwn(previous, field)) Object.assign(container, { [field]: previous[field] });
        else delete container[field];
      }
    }, active !== 'general');
  };

  const requestStop = async () => {
    if (!canEdit() || stopped() || !runtimeDirty()) return;
    const id = props.serviceID;
    setStopping(true);
    setStopRequested(true);
    try {
      await props.onRequestStop();
    } catch (reason) {
      if (!disposed && props.serviceID === id) {
        setStopRequested(false);
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    } finally {
      if (!disposed && props.serviceID === id) setStopping(false);
    }
  };

  const checkedScope = (id: string) => {
    if (id === 'runtime') return settingText('runtimeConfiguration');
    if (id === 'compose') return settingText('composeServices');
    if (id === 'template_source') return i18n.t('webServices.market.sourceVersion');
    return sections.includes(id as SectionID) ? sectionTitle(id as SectionID) : id;
  };

  const openPathPicker = (resourceID: string) => {
    if (!canEdit()) return;
    setPickerTarget({
      service: draft()?.deployment === "compose" ? composeService() : undefined,
      resourceID,
    });
    setPickerOpen(true);
  };

  const sectionVisible = (id: SectionID) => {
    if (id === "lifecycle") return draft()?.deployment === "host";
    if (id === "parameters") return runtimeConfigurationEditable();
    if (
      ["environment", "storage", "resources", "network", "security"].includes(
        id,
      )
    )
      return ["container", "compose"].includes(draft()?.deployment ?? "");
    return true;
  };

  const footer = () => (
    <div class="flex w-full flex-wrap items-center gap-x-2 gap-y-2">
      <div role="status" class="managed-settings-summary mr-auto text-xs text-muted-foreground">
        <Show when={stopRequested() && stopped() && runtimeDirty() && !plan() && readConfirmed()}>
          <span class="block font-medium text-foreground">{settingText('stoppedReview')}</span>
        </Show>
        {dirtyCount()
          ? settingText(dirtyCount() === 1 ? 'unsavedSingle' : 'unsavedCount', { count: dirtyCount() })
          : settingText("noUnsavedChanges")}
        <Show when={dirtyCount()}><span class="block text-foreground">{pendingSections().map(changeLabel).join(' / ')}</span></Show>
      </div>
      <Button
        size="sm"
        variant="ghost"
        class="cursor-pointer"
        onClick={resetSection}
        disabled={!currentDirty() || !canEdit() || savingMetadata() || (section() === "general" && !canEditDetails())}
      >
        <Refresh class="mr-1.5 h-3.5 w-3.5" />
        {settingText("resetSection")}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        class="cursor-pointer"
        onClick={() => {
          const original = loaded();
          if (!canEdit() || !original || savingMetadata()) return;
          setSourceBaseline(undefined);
          setDraft(clone(original));
          if (!original.runtime.compose?.[composeService()]) setComposeService(Object.keys(original.runtime.compose ?? {}).sort()[0] ?? '');
          setPlan(null); setAcceptedRisks({}); setStopRequested(false);
        }}
        disabled={!dirtyCount() || !canEdit() || savingMetadata()}
      >
        {settingText("resetAll")}
      </Button>
      <Show when={metadataDirty()}>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void saveMetadata()}
          disabled={!canSaveDetails()}
        >
          {settingText("saveDetails")}
        </Button>
      </Show>
      <Show when={runtimeDirty()}>
        <Show
          when={stopped()}
          fallback={
            <Button
              size="sm"
              variant="default"
              onClick={() => void requestStop()}
              disabled={!canEdit()}
            >
              {stopping() ? i18n.t('webServices.managed.stages.stopping') : settingText('stopBeforeApply')}
            </Button>
          }
        >
          <Button
            size="sm"
            variant="outline"
            onClick={() => void preflight()}
            disabled={!canEdit()}
          >
            {settingText("preflight")}
          </Button>
          <Show when={plan()}><Button
            size="sm"
            variant="default"
            onClick={() => void apply()}
            disabled={
              !canEdit() ||
              !plan() ||
              (plan()?.risks ?? []).some((risk) => !acceptedRisks()[risk.id])
            }
          >
            {settingText("apply")}
          </Button></Show>
        </Show>
      </Show>
    </div>
  );

  return (
    <>
      <HostedSettingsPanel embedded={props.embedded} target={{ section: 'services', resource: props.serviceID }} open={props.open} onClose={() => props.onOpenChange(false)}
        fallback={body => (      <EnvAppDrawer
        open={props.open}
        onOpenChange={(open) => {
          if (!applying() && !savingMetadata())
            props.onOpenChange(open);
        }}
        class="managed-service-settings-drawer"
        bodyClass="flex min-h-0 h-full flex-col"
        title={settingText("title", { name: props.serviceName })}
        bodyDescription={settingText("description")}
      >
{body}</EnvAppDrawer>)}>
        {/* IMPORTANT: The global category owns scrolling. Retain this exact editor
            and its draft, but never nest a full drawer layout inside Settings. */}
        <div class={embedded() ? "managed-settings-embedded" : "flex min-h-0 h-full flex-col"}><div class={embedded() ? "min-w-0" : "min-h-0 flex-1 overflow-auto"}>
        <Show
          when={draft()}
          fallback={
            <div class="flex min-h-[20rem] items-center justify-center gap-2 text-[length:var(--floe-type-body)] text-muted-foreground">
              <Show when={!error()} fallback={<div class="space-y-3 text-center"><p role="alert">{error()}</p><Button size="sm" variant="outline" onClick={() => void load()}>{i18n.t('common.actions.retry')}</Button></div>}>
                <ManagedServiceShapingOrb />
                <span role="status">{settingText("loading")}</span>
              </Show>
            </div>
          }
        >
          {(resolved) => (
            <div
              class="managed-settings-layout flex min-h-0 flex-1 overflow-hidden"
              data-testid="managed-service-settings" aria-busy={loading()}
            >
              <Show when={embedded()} fallback={              <nav
                class="managed-settings-navigation"
                aria-label={settingText("sections")}
              >
                <For each={sections.filter(sectionVisible)}>
                  {(id) => (
                    <button
                      type="button"
                      class={cn(
                        "mb-0.5 flex h-8 w-full cursor-pointer items-center rounded-md px-2.5 text-left text-xs font-medium transition-colors",
                        section() === id
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                      )}
                      aria-current={section() === id ? "page" : undefined}
                      onClick={() => setSection(id)}
                    >
                      {settingText(`section.${id}`)}
                    </button>
                  )}
                </For>
              </nav>
}><Tabs ariaLabel={settingText("sections")} class="managed-settings-tabs" activeId={section()}
                items={sections.filter(sectionVisible).map(id => ({ id, label: sectionTitle(id), domId: `${sectionDOMID}-${id}`, panelId: `${sectionDOMID}-content` }))}
                onChange={id => setSection(id as SectionID)} size="sm" features={{ indicator: { mode: 'pill' } }} />
              </Show>
              <div class="managed-settings-content" id={`${sectionDOMID}-content`} role={embedded() ? "tabpanel" : undefined} aria-labelledby={embedded() ? `${sectionDOMID}-${section()}` : undefined}>
                <Show when={resolved().deployment === 'compose' && section() !== 'general' && Object.keys(resolved().runtime.compose ?? {}).length > 0}>
                  <div class="managed-settings-target">
                    <span>{settingText('composeService')}</span>
                    <SettingsSelect section="services" resource={props.serviceID} active={props.open}
                      ariaLabel={settingText('composeService')} value={composeService()}
                      options={Object.keys(resolved().runtime.compose ?? {}).sort().map(value => ({ value, label: value }))}
                      onChange={setComposeService} />
                  </div>
                </Show>
                <Show when={error()}>
                  <div
                    class="mb-4 rounded-md border border-destructive/25 bg-destructive/[0.06] px-3 py-2 text-xs text-destructive"
                    role="alert"
                  >
                    {error()}
                    <Show when={!readConfirmed()}><Button size="sm" variant="outline" disabled={loading()} onClick={() => void load()}>{i18n.t('common.actions.retry')}</Button></Show>
                  </div>
                  <Show when={props.onEditTemplate && props.canManage}><Button size="sm" variant="outline" onClick={() => props.onEditTemplate?.()}>{i18n.t("webServices.managed.editTemplate")}</Button></Show>
                </Show>

                <Show when={loaded()?.source_version}>
                  <section class="mb-4 space-y-3 rounded-lg border bg-muted/20 p-4" aria-label={i18n.t('webServices.market.sourceVersion')}>
                    <div class="flex flex-wrap items-start justify-between gap-3">
                      <div class="min-w-0 space-y-1">
                        <h3 class="text-xs font-semibold">{i18n.t('webServices.market.sourceVersion')} · {loaded()?.source_version?.revision}<Show when={draft()?.selected_source_sha256}> → {draft()?.source_version?.revision}</Show></h3>
                        <p class="break-all text-xs text-muted-foreground">{loaded()?.source_version?.repository} · {loaded()?.source_version?.commit_sha.slice(0,12)}</p>
                      </div>
                      <Show when={loaded()?.available_source_version && (loaded()?.source_review_required || loaded()?.available_source_version?.sha256 !== loaded()?.source_version?.sha256)}>
                        <Button size="sm" variant="outline" disabled={!canEdit() || runtimeDirty()} onClick={() => void reviewSource()}>{i18n.t('webServices.market.reviewUpdate')}</Button>
                      </Show>
                    </div>
                    <Show when={draft()?.selected_source_sha256}>
                      <For each={draft()?.source_notices ?? []}>{notice => <div class="space-y-1 text-xs">
                        <p class="font-medium">{sourceNoticeText(notice,'title')}</p><p class="text-muted-foreground">{sourceNoticeText(notice,'description')}</p>
                        <Show when={notice.acknowledgement_required}><Checkbox disabled={!canEdit()} checked={draft()?.accepted_notice_revisions?.[notice.id] === notice.revision} onChange={checked => updateDraft(value => {value.accepted_notice_revisions = {...value.accepted_notice_revisions,[notice.id]:checked ? notice.revision : 0};})} label={i18n.t('webServices.managed.noticeAcceptance')} /></Show>
                      </div>}</For>
                    </Show>
                    <Show when={loaded()?.source_review_required}><p role="status" class="text-xs text-muted-foreground">{i18n.t('webServices.market.sourceReviewRequired')}</p></Show>
                  </section>
                </Show>
                <Show when={section() === "general"}>
                  <section class="max-w-3xl space-y-4">
                    <header>
                      <Show when={!embedded()}><h3 class="text-sm font-semibold">{sectionTitle("general")}</h3></Show>
                      <p class="mt-1 text-xs text-muted-foreground">
                        {settingText("generalHelp")}
                      </p>
                    </header>
                    <div class="managed-settings-fields">
                      <label>
                        <span class="mb-1 block text-xs font-medium">
                          {settingText("name")}{" "}
                          <span class="text-destructive">*</span>
                        </span>
                        <Input
                          value={resolved().name}
                          readOnly={!canEditDetails()}
                          required aria-invalid={invalidName() || undefined}
                          aria-describedby={invalidName() ? `${sectionDOMID}-name-error` : undefined}
                          maxlength={80}
                          onInput={(event) =>
                            updateDraft((value) => {
                              value.name = event.currentTarget.value;
                            }, false)
                          }
                        />
                        <Show when={invalidName()}>
                          <span id={`${sectionDOMID}-name-error`} role="alert" class="text-destructive">{i18n.t('webServices.dialog.nameRequired')}</span>
                        </Show>
                      </label>
                      <label>
                        <span class="mb-1 block text-xs font-medium">
                          {settingText("accessMode")}
                        </span>
                        <SettingsSelect section="services" resource={props.serviceID} active={props.open} class="managed-settings-select" ariaLabel={settingText("accessMode")}
                          disabled={!canEditDetails()} value={resolved().access_mode} options={[{ value: 'unified_proxy', label: settingText('unifiedProxy') }, { value: 'desktop_loopback', label: settingText('desktopLoopback') }]}
                          onChange={next => updateDraft(value => { value.access_mode = next as AccessMode; }, false)} />
                        <Show when={resolved().access_mode === 'desktop_loopback'}><span class="mt-1 block min-h-4 text-[11px] text-muted-foreground">
                          {settingText("accessModeHelp")}
                        </span></Show>
                      </label>
                    <label class="managed-settings-field managed-settings-field--multiline">
                      <span class="mb-1 block text-xs font-medium">
                        {settingText("serviceDescription")}
                      </span>
                      <Textarea
                        rows={3}
                        readOnly={!canEditDetails()}
                          value={resolved().description ?? ""}
                        maxlength={4000}
                        onInput={(event) =>
                          updateDraft((value) => {
                            value.description = event.currentTarget.value;
                          }, false)
                        }
                      />
                    </label>
                    </div>
                    <Show when={resolved().locked?.length}><SettingsDisclosure title={i18n.t('settings.connection.technicalInformation')}>
                    <For
                      each={resolved().locked?.filter(
                        (item) =>
                          item.path === "runtime.identity" ||
                          item.path === "runtime.image" ||
                          (!runtimeConfigurationEditable() &&
                            item.duplicate_to_edit),
                      )}
                    >
                      {(item) => (
                        <div class="flex items-start gap-2 rounded-md border bg-muted/20 px-3 py-2">
                          <Lock class="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                          <div class="min-w-0">
                            <div class="text-xs font-medium">{item.path}</div>
                            <p class="mt-0.5 text-[11px] text-muted-foreground">
                              {item.reason}
                            </p>
                            <Show when={item.duplicate_to_edit}>
                              <Button
                                size="sm"
                                variant="ghost"
                                class="mt-1 h-auto cursor-pointer p-0 text-xs text-primary hover:bg-transparent"
                                disabled={!canEdit()} onClick={props.onDuplicateTemplate}
                              >
                                {settingText("duplicateToEdit")}
                              </Button>
                            </Show>
                          </div>
                        </div>
                      )}
                    </For>
                    </SettingsDisclosure></Show>
                  </section>
                </Show>

                <Show when={section() === "parameters"}>
                  <section class="max-w-4xl space-y-5">
                    <header>
                      <Show when={!embedded()}><h3 class="text-sm font-semibold">{settingText("section.parameters")}</h3></Show>
                      <p class="mt-1 text-xs text-muted-foreground">
                        {settingText("parametersHelp")}
                      </p>
                    </header>
                    <Show when={currentContainer()} keyed>
                      {(container) => (
                        <div class="managed-settings-fields">
                          <label>
                            <span class="mb-1 block text-xs font-medium">
                              {settingText("entrypoint")}
                            </span>
                            <Input
                              class="h-8 font-mono text-xs"
                              readOnly={!canEdit()} value={container.entrypoint ?? ""}
                              placeholder="/usr/local/bin/start"
                              onInput={(event) =>
                                updateContainer((value) => {
                                  value.entrypoint = event.currentTarget.value;
                                })
                              }
                            />
                          </label>
                          <label>
                            <span class="mb-1 block text-xs font-medium">
                              {settingText("restartPolicy")}
                            </span>
                            <SettingsSelect section="services" resource={props.serviceID} active={props.open} class="managed-settings-select" ariaLabel={settingText("restartPolicy")}
                              disabled={!canEdit()} value={container.restart_policy ?? 'no'} options={['no', 'unless-stopped', 'always', 'on-failure'].map(value => ({ value, label: value }))}
                              onChange={next => updateContainer(value => { value.restart_policy = next; })} />
                          </label>
                          <div class="managed-settings-full-field">
                            <TextListField
                              disabled={!canEdit()} label={settingText("commandArguments")}
                              value={container.command}
                              placeholder={"--listen\n0.0.0.0"}
                              onInput={(value) =>
                                updateContainer((next) => {
                                  next.command = value;
                                })
                              }
                            />
                          </div>
                        </div>
                      )}
                    </Show>
                    <div>
                      <div class="mb-2 flex items-center justify-between">
                        <h4 class="text-xs font-semibold">
                          {settingText("templateParameters")}
                        </h4>
                      </div>
                      <div class="divide-y overflow-hidden rounded-lg border">
                        <For each={resolved().parameter_definitions ?? Object.keys(resolved().parameters ?? {}).map(name => ({name,type:"string"}))}>
                          {(parameter) => (
                            <div class="managed-settings-parameter">
                              <label class="text-xs" for={`${sectionDOMID}-parameter-${parameter.name}`}>{parameter.name}</label>
                              <Input
                                id={`${sectionDOMID}-parameter-${parameter.name}`}
                                readOnly={!canEdit()} type={parameter.type === "secret" ? "password" : "text"}
                                autocomplete="off"
                                class="h-8"
                                placeholder={parameter.type === "secret" && resolved().configured_secret_parameters?.includes(parameter.name) ? settingText("secretConfigured") : undefined}
                                value={parameter.type === "secret" ? resolved().secret_parameters?.[parameter.name] ?? "" : resolved().parameters?.[parameter.name] ?? ""}
                                onInput={(event) =>
                                  updateDraft((next) => {
                                    if (parameter.type === "secret") next.secret_parameters = {...next.secret_parameters,[parameter.name]:event.currentTarget.value};
                                    else next.parameters = {...next.parameters,[parameter.name]:event.currentTarget.value};
                                  })
                                }
                              />
                            </div>
                          )}
                        </For>
                        <Show
                          when={
                            (resolved().parameter_definitions?.length ?? Object.keys(resolved().parameters ?? {}).length) ===
                            0
                          }
                        >
                          <p class="px-3 py-6 text-center text-xs text-muted-foreground">
                            {settingText("noParameters")}
                          </p>
                        </Show>
                      </div>
                    </div>
                    <Show when={currentContainer()} keyed>{container => <ServiceLabelFields readOnly={!canEdit()} value={container.labels ?? {}} text={settingText} onChange={labels => updateContainer(next => { next.labels = labels; })} />}</Show>
                  </section>
                </Show>

                <Show
                  when={section() === "environment" && currentContainer()}
                  keyed
                >
                  {(container) => (
                    <section class="max-w-4xl">
                      <header class="flex items-end justify-between gap-3">
                        <div>
                          <Show when={!embedded()}><h3 class="text-sm font-semibold">{settingText("section.environment")}</h3></Show>
                          <p class="mt-1 text-xs text-muted-foreground">
                            {settingText("environmentHelp")}
                          </p>
                        </div>
                        <Button disabled={!canEdit()}
                          size="sm"
                          variant="outline"
                          class="cursor-pointer"
                          onClick={() =>
                            updateContainer((value) => {
                              value.environment = [
                                ...(value.environment ?? []),
                                { name: "", value: "" },
                              ];
                            })
                          }
                        >
                          <Plus class="mr-1 h-3.5 w-3.5" />
                          {settingText("addVariable")}
                        </Button>
                      </header>
                      <div class="mt-4 space-y-2">
                        <For each={container.environment ?? []}>
                          {(item, index) => (
                            <div class="managed-settings-entry managed-settings-entry--environment">
                              <label class="managed-settings-entry-field"><span>{settingText('name')}</span>
                                <Input readOnly={!canEdit()}
                                  class="h-8 font-mono text-xs"
                                  value={item.name}
                                  placeholder="API_BASE_URL"
                                  onInput={(event) =>
                                    updateContainer((value) => {
                                      value.environment![index()].name =
                                        event.currentTarget.value;
                                    })
                                  }
                                />
                              </label>
                              <label class="managed-settings-entry-field"><span>{settingText('variableValue')}</span>
                                <Input readOnly={!canEdit()}
                                  class="h-8 font-mono text-xs"
                                  type={item.secret ? "password" : "text"}
                                  value={item.value ?? ""}
                                  placeholder={
                                    item.secret && item.has_value
                                      ? settingText("secretConfigured")
                                      : settingText("variableValue")
                                  }
                                  onInput={(event) =>
                                    updateContainer((value) => {
                                      value.environment![index()].value =
                                        event.currentTarget.value;
                                      value.environment![index()].clear = false;
                                    })
                                  }
                                />
                              </label>
                              <label class="flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-xs">
                                <Checkbox disabled={!canEdit()}
                                  checked={Boolean(item.secret)}
                                  onChange={(checked) =>
                                    updateContainer((value) => {
                                      value.environment![index()].secret =
                                        checked;
                                      value.environment![index()].value = "";
                                    })
                                  }
                                />
                                {settingText("secret")}
                              </label>
                              <Button disabled={!canEdit()}
                                size="icon"
                                variant="ghost"
                                class="cursor-pointer px-0"
                                aria-label={settingText('removeItem', { name: item.name || `${sectionTitle('environment')} ${index() + 1}` })}
                                onClick={() =>
                                  updateContainer((value) => {
                                    value.environment =
                                      value.environment!.filter(
                                        (_, position) => position !== index(),
                                      );
                                  })
                                }
                              >
                                <Trash class="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          )}
                        </For>
                      </div>
                    </section>
                  )}
                </Show>

                <Show
                  when={section() === "storage" && currentContainer()}
                  keyed
                >
                  {(container) => (
                    <section class="max-w-5xl">
                      <header class="flex items-end justify-between">
                        <div>
                          <Show when={!embedded()}><h3 class="text-sm font-semibold">{settingText("section.storage")}</h3></Show>
                          <p class="mt-1 text-xs text-muted-foreground">
                            {settingText("storageHelp")}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          class="cursor-pointer"
                          disabled={!canEdit() || resolved().template_source === "builtin"}
                          onClick={() =>
                            updateContainer((value) => {
                              value.mounts = [
                                ...(value.mounts ?? []),
                                {
                                  resource_id: `mount-${secureRandomUUID()}`,
                                  type: "bind",
                                  source: "",
                                  target: "/data",
                                },
                              ];
                            })
                          }
                        >
                          <Plus class="mr-1 h-3.5 w-3.5" />
                          {settingText("addMount")}
                        </Button>
                      </header>
                      <div class="mt-4 overflow-hidden rounded-lg border">
                        <For each={container.mounts ?? []}>
                          {(mount, index) => (
                            <div class="managed-settings-entry managed-settings-entry--mount">
                              <div class="managed-settings-entry-field"><span>{settingText('mountType')}</span><SettingsSelect section="services" resource={props.serviceID} active={props.open} class="managed-settings-select" ariaLabel={settingText('mountType')}
                                value={mount.type} disabled={!canEdit() || managedMountLocked(mount.resource_id)} options={['workspace', 'bind', 'volume', 'tmpfs'].map(value => ({ value, label: value }))}
                                onChange={nextType => updateContainer(value => {
                                  const next = value.mounts![index()]; next.type = nextType as MountSetting['type'];
                                  next.source = nextType === 'volume' ? `service-${next.resource_id}` : '';
                                  next.tmpfs_options = nextType === 'tmpfs' ? ['rw', 'noexec', 'nosuid', 'nodev', 'size=536870912'] : undefined;
                                })} /></div>
                              <div class="managed-settings-entry-field">
                                <label for={`${sectionDOMID}-source-${index()}`}>
                                  {mount.type === 'bind' ? i18n.t('containers.run.hostPath')
                                    : mount.type === 'volume' ? i18n.t('containers.run.volumeName')
                                    : mount.type === 'tmpfs' ? settingText('tmpfsOptions') : settingText('section.storage')}
                                </label>
                                <div class="flex min-w-0 items-center gap-1">
                                  <Input id={`${sectionDOMID}-source-${index()}`}
                                    class="h-8 min-w-0 font-mono text-xs"
                                    value={
                                      mount.type === "tmpfs"
                                        ? (mount.tmpfs_options ?? []).join(",")
                                        : (mount.source ?? "")
                                    }
                                    readOnly={!canEdit() ||
                                      mount.type === "workspace" ||
                                      managedMountLocked(mount.resource_id)
                                    }
                                    placeholder={
                                      mount.type === "bind"
                                        ? "/host/path"
                                        : mount.type === "volume"
                                          ? "service-data"
                                          : mount.type === "tmpfs"
                                            ? "rw,noexec,nosuid,nodev,size=536870912"
                                            : mount.resource_id
                                    }
                                    onInput={(event) =>
                                      updateContainer((value) => {
                                        const next = value.mounts![index()];
                                        if (next.type === "tmpfs") {
                                          next.tmpfs_options = event.currentTarget.value
                                            .split(",")
                                            .map((item) => item.trim())
                                            .filter(Boolean);
                                        } else {
                                          next.source = event.currentTarget.value;
                                        }
                                      })
                                    }
                                  />
                                  <Show when={mount.type === "bind"}>
                                    <Button aria-label={settingText('chooseMount', { name: mount.target || String(index() + 1) })} disabled={!canEdit()}
                                      size="icon"
                                      variant="ghost"
                                      class="shrink-0 cursor-pointer px-0"
                                      onClick={() =>
                                        openPathPicker(mount.resource_id)
                                      }
                                    >
                                      <FolderOpen class="h-3.5 w-3.5" />
                                    </Button>
                                  </Show>
                                </div>
                              </div>
                              <label class="managed-settings-entry-field"><span>{i18n.t('containers.run.containerPath')}</span>
                                <Input
                                  class="h-8 font-mono text-xs"
                                  value={mount.target}
                                  readOnly={!canEdit() || managedMountLocked(
                                    mount.resource_id,
                                  )}
                                  placeholder="/workspace"
                                  onInput={(event) =>
                                    updateContainer((value) => {
                                      value.mounts![index()].target =
                                        event.currentTarget.value;
                                    })
                                  }
                                />
                              </label>
                              <label class="flex cursor-pointer items-center gap-1 text-xs">
                                <Checkbox disabled={!canEdit()}
                                  checked={Boolean(mount.read_only)}
                                  onChange={(checked) =>
                                    updateContainer((value) => {
                                      value.mounts![index()].read_only =
                                        checked;
                                    })
                                  }
                                />
                                {i18n.t('runtimeConfig.readOnly')}
                              </label>
                              <Button aria-label={settingText('removeItem', { name: mount.target || `${sectionTitle('storage')} ${index() + 1}` })}
                                size="icon"
                                variant="ghost"
                                class="cursor-pointer px-0"
                                disabled={!canEdit() ||
                                  managedMountLocked(mount.resource_id)
                                }
                                onClick={() =>
                                  updateContainer((value) => {
                                    value.mounts = value.mounts!.filter(
                                      (_, position) => position !== index(),
                                    );
                                  })
                                }
                              >
                                <Trash class="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          )}
                        </For>
                      </div>
                    </section>
                  )}
                </Show>

                <Show
                  when={section() === "resources" && currentContainer()}
                  keyed
                >
                  {(container) => (
                    <section class="max-w-3xl">
                      <header>
                        <Show when={!embedded()}><h3 class="text-sm font-semibold">{settingText("section.resources")}</h3></Show>
                        <p class="mt-1 text-xs text-muted-foreground">
                          {settingText("resourcesHelp")}
                        </p>
                      </header>
                      <div class="managed-settings-fields">
                        <ResourceLimit label={settingText('cpus')} value={container.cpus} step="0.25"
                          serviceID={props.serviceID} readOnly={!canEdit()} text={settingText}
                          onInput={value => updateContainer(next => { next.cpus = value; })} />
                        <ResourceLimit label={i18n.t('containers.run.memory')} value={container.memory_bytes} memory
                          serviceID={props.serviceID} readOnly={!canEdit()} text={settingText}
                          onInput={value => updateContainer(next => { next.memory_bytes = value; })} />
                        <ResourceLimit label={settingText('pidsLimit')} value={container.pids_limit}
                          serviceID={props.serviceID} readOnly={!canEdit()} text={settingText}
                          onInput={value => updateContainer(next => { next.pids_limit = value; })} />
                        <ResourceLimit label={i18n.t('containers.run.sharedMemory')} value={container.shm_size_bytes} memory
                          serviceID={props.serviceID} readOnly={!canEdit()} text={settingText}
                          onInput={value => updateContainer(next => { next.shm_size_bytes = value; })} />
                      </div>
                    </section>
                  )}
                </Show>

                <Show
                  when={section() === "network" && currentContainer()}
                  keyed
                >
                  {(container) => (
                    <section class="max-w-5xl">
                      <header>
                        <Show when={!embedded()}><h3 class="text-sm font-semibold">{settingText("section.network")}</h3></Show>
                        <p class="mt-1 text-xs text-muted-foreground">
                          {settingText("networkHelp")}
                        </p>
                      </header>
                      <div class="managed-settings-fields">
                        <label class="text-xs">
                          {settingText("networkMode")}
                          <Input
                            class="mt-1 h-8 font-mono"
                            value={container.network_mode ?? ""}
                            readOnly={!canEdit() || resolved().template_source === "builtin"}
                            placeholder="bridge"
                            onInput={(event) =>
                              updateContainer((value) => {
                                value.network_mode = event.currentTarget.value;
                              })
                            }
                          />
                        </label>
                        <label class="text-xs">
                          {settingText("pidMode")}
                          <Input
                            class="mt-1 h-8 font-mono"
                            value={container.pid_mode ?? ""}
                            readOnly={!canEdit() || resolved().template_source === "builtin"}
                            placeholder="private"
                            onInput={(event) =>
                              updateContainer((value) => {
                                value.pid_mode = event.currentTarget.value;
                              })
                            }
                          />
                        </label>
                        <label class="text-xs">
                          {settingText("ipcMode")}
                          <Input
                            class="mt-1 h-8 font-mono"
                            value={container.ipc_mode ?? ""}
                            readOnly={!canEdit() || resolved().template_source === "builtin"}
                            placeholder="private"
                            onInput={(event) =>
                              updateContainer((value) => {
                                value.ipc_mode = event.currentTarget.value;
                              })
                            }
                          />
                        </label>
                      </div>
                      <div class="mt-5 flex items-center justify-between">
                        <h4 class="text-xs font-semibold">
                          {settingText("additionalPorts")}
                        </h4>
                        <Button
                          size="sm"
                          variant="outline"
                          class="cursor-pointer"
                          disabled={!canEdit() || resolved().template_source === "builtin"}
                          onClick={() =>
                            updateContainer((value) => {
                              value.ports = [
                                ...(value.ports ?? []),
                                {
                                  resource_id: `port-${secureRandomUUID()}`,
                                  container_port: 3000,
                                  host_port: 0,
                                  host_ip: "127.0.0.1",
                                  protocol: "tcp",
                                },
                              ];
                            })
                          }
                        >
                          <Plus class="mr-1 h-3.5 w-3.5" />
                          {settingText("addPort")}
                        </Button>
                      </div>
                      <div class="mt-2 space-y-2">
                        <For each={container.ports ?? []}>
                          {(port, index) => (
                            <div class="managed-settings-entry managed-settings-entry--port">
                              <label class="managed-settings-entry-field"><span>{i18n.t('containers.run.listenAddress')}</span><Input readOnly={!canEdit()} aria-label={i18n.t('containers.run.listenAddress')}
                                class="h-8 font-mono text-xs"
                                value={port.host_ip ?? ""}
                                placeholder="127.0.0.1"
                                onInput={(event) =>
                                  updateContainer((value) => {
                                    value.ports![index()].host_ip =
                                      event.currentTarget.value;
                                  })
                                }
                              /></label>
                              <label class="managed-settings-entry-field"><span>{i18n.t('containers.run.hostPort')}</span><Input readOnly={!canEdit()} aria-label={i18n.t('containers.run.hostPort')}
                                class="h-8 font-mono text-xs"
                                type="number"
                                value={port.host_port ?? 0}
                                onInput={(event) =>
                                  updateContainer((value) => {
                                    value.ports![index()].host_port = Number(
                                      event.currentTarget.value,
                                    );
                                  })
                                }
                              /></label>
                              <label class="managed-settings-entry-field"><span>{i18n.t('containers.run.containerPort')}</span><Input readOnly={!canEdit()} aria-label={i18n.t('containers.run.containerPort')}
                                class="h-8 font-mono text-xs"
                                type="number"
                                value={port.container_port}
                                onInput={(event) =>
                                  updateContainer((value) => {
                                    value.ports![index()].container_port =
                                      Number(event.currentTarget.value);
                                  })
                                }
                              /></label>
                              <div class="managed-settings-entry-field"><span>{i18n.t('containers.run.protocol')}</span><SettingsSelect disabled={!canEdit()} section="services" resource={props.serviceID} active={props.open} class="managed-settings-select" ariaLabel={i18n.t('containers.run.protocol')}
                                value={port.protocol ?? 'tcp'} options={['tcp', 'udp'].map(value => ({ value, label: value }))}
                                onChange={next => updateContainer(value => { value.ports![index()].protocol = next as 'tcp' | 'udp'; })} /></div>
                              <Button aria-label={settingText('removeItem', { name: `${i18n.t('containers.run.containerPort')} ${port.container_port}/${port.protocol ?? 'tcp'}` })} disabled={!canEdit()}
                                size="icon"
                                variant="ghost"
                                class="cursor-pointer px-0"
                                onClick={() =>
                                  updateContainer((value) => {
                                    value.ports = value.ports!.filter(
                                      (_, position) => position !== index(),
                                    );
                                  })
                                }
                              >
                                <Trash class="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          )}
                        </For>
                      </div>
                    </section>
                  )}
                </Show>

                <Show
                  when={section() === "security" && currentContainer()}
                  keyed
                >
                  {(container) => (
                    <section class="max-w-4xl">
                      <header>
                        <Show when={!embedded()}><h3 class="text-sm font-semibold">{settingText("section.security")}</h3></Show>
                        <p class="mt-1 text-xs text-muted-foreground">
                          {settingText("securityHelp")}
                        </p>
                      </header>
                      <div class="mt-4 grid gap-3 sm:grid-cols-2">
                        <label class="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs">
                          <Checkbox
                            checked={Boolean(container.privileged)}
                            disabled={!canEdit() || resolved().template_source === "builtin"}
                            onChange={(checked) =>
                              updateContainer((value) => {
                                value.privileged = checked;
                              })
                            }
                          />
                          {settingText("privileged")}
                        </label>
                        <label class="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs">
                          <Checkbox
                            checked={container.read_only_root}
                            disabled={!canEdit() || resolved().template_source === "builtin"}
                            onChange={(checked) =>
                              updateContainer((value) => {
                                value.read_only_root = checked;
                              })
                            }
                          />
                          {settingText("readOnlyRoot")}
                        </label>
                        <label class="sm:col-span-2">
                          <span class="mb-1 block text-xs">
                            {settingText("containerUser")}
                          </span>
                          <Input readOnly={!canEdit()}
                            class="h-8 font-mono text-xs"
                            value={container.user ?? ""}
                            placeholder="1000:1000"
                            onInput={(event) =>
                              updateContainer((value) => {
                                value.user = event.currentTarget.value;
                              })
                            }
                          />
                        </label>
                        <TextListField
                          label={settingText("capAdd")}
                          value={container.cap_add}
                          disabled={!canEdit() || resolved().template_source === "builtin"}
                          placeholder="NET_ADMIN"
                          onInput={(value) =>
                            updateContainer((next) => {
                              next.cap_add = value;
                            })
                          }
                        />
                        <TextListField
                          label={settingText("capDrop")}
                          value={container.cap_drop}
                          disabled={!canEdit() || resolved().template_source === "builtin"}
                          placeholder="ALL"
                          onInput={(value) =>
                            updateContainer((next) => {
                              next.cap_drop = value;
                            })
                          }
                        />
                        <TextListField
                          label={settingText("securityOptions")}
                          value={container.security_opts}
                          disabled={!canEdit() || resolved().template_source === "builtin"}
                          placeholder="no-new-privileges:true"
                          onInput={(value) =>
                            updateContainer((next) => {
                              next.security_opts = value;
                            })
                          }
                        />
                      </div>
                      <div class="mt-5">
                        <div class="mb-2 flex items-center justify-between">
                          <h4 class="text-xs font-semibold">
                            {settingText("devices")}
                          </h4>
                          <Button
                            size="sm"
                            variant="outline"
                            class="cursor-pointer"
                            disabled={!canEdit() || resolved().template_source === "builtin"}
                            onClick={() =>
                              updateContainer((value) => {
                                value.devices = [
                                  ...(value.devices ?? []),
                                  {
                                    resource_id: `device-${secureRandomUUID()}`,
                                    host_path: "",
                                    container_path: "",
                                    permissions: "rwm",
                                  },
                                ];
                              })
                            }
                          >
                            <Plus class="mr-1 h-3.5 w-3.5" />
                            {settingText("addDevice")}
                          </Button>
                        </div>
                        <div class="space-y-2">
                          <For each={container.devices ?? []}>
                            {(device, index) => (
                              <div class="managed-settings-entry managed-settings-entry--device">
                                <label class="managed-settings-entry-field"><span>{i18n.t('containers.run.hostPath')}</span>
                                  <Input
                                    class="h-8 font-mono text-xs"
                                    value={device.host_path}
                                    placeholder="/dev/dri"
                                    readOnly={!canEdit() ||
                                      resolved().template_source === "builtin"
                                    }
                                    onInput={(event) =>
                                      updateContainer((value) => {
                                        value.devices![index()].host_path =
                                          event.currentTarget.value;
                                      })
                                    }
                                  />
                                </label>
                                <label class="managed-settings-entry-field"><span>{i18n.t('containers.run.containerPath')}</span>
                                  <Input
                                    class="h-8 font-mono text-xs"
                                    value={device.container_path}
                                    placeholder="/dev/dri"
                                    readOnly={!canEdit() ||
                                      resolved().template_source === "builtin"
                                    }
                                    onInput={(event) =>
                                      updateContainer((value) => {
                                        value.devices![index()].container_path =
                                          event.currentTarget.value;
                                      })
                                    }
                                  />
                                </label>
                                <label class="managed-settings-entry-field"><span>{i18n.t('containers.run.permissions')}</span>
                                  <Input
                                    class="h-8 font-mono text-xs"
                                    value={device.permissions ?? "rwm"}
                                    placeholder="rwm"
                                    readOnly={!canEdit() ||
                                      resolved().template_source === "builtin"
                                    }
                                    onInput={(event) =>
                                      updateContainer((value) => {
                                        value.devices![index()].permissions =
                                          event.currentTarget.value;
                                      })
                                    }
                                  />
                                </label>
                                <Button aria-label={settingText('removeItem', { name: device.host_path || `${settingText('devices')} ${index() + 1}` })}
                                  size="icon"
                                  variant="ghost"
                                  class="cursor-pointer px-0"
                                  disabled={!canEdit() ||
                                    resolved().template_source === "builtin"
                                  }
                                  onClick={() =>
                                    updateContainer((value) => {
                                      value.devices = value.devices!.filter(
                                        (_, position) => position !== index(),
                                      );
                                    })
                                  }
                                >
                                  <Trash class="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>
                      <Show when={resolved().template_source === "builtin"}>
                        <div class="mt-4 flex items-start gap-2 rounded-md border border-warning/25 bg-warning/[0.05] px-3 py-2">
                          <Lock class="mt-0.5 h-3.5 w-3.5 text-warning" />
                          <div>
                            <p class="text-xs font-medium">
                              {settingText("builtInSecurityLocked")}
                            </p>
                            <p class="mt-0.5 text-[11px] text-muted-foreground">
                              {settingText("builtInSecurityLockedHelp")}
                            </p>
                            <Button
                              size="sm"
                              variant="ghost"
                              class="mt-1 h-auto cursor-pointer p-0 text-xs text-primary hover:bg-transparent"
                              disabled={!canEdit()} onClick={props.onDuplicateTemplate}
                            >
                              {settingText("duplicateToEdit")}
                            </Button>
                          </div>
                        </div>
                      </Show>
                    </section>
                  )}
                </Show>

                <Show
                  when={section() === "lifecycle" && resolved().runtime.host}
                  keyed
                >
                  {(host) => (
                    <section class="flex max-w-5xl flex-col">
                      <header>
                        <Show when={!embedded()}><h3 class="text-sm font-semibold">{settingText("section.lifecycle")}</h3></Show>
                        <p class="mt-1 text-xs text-muted-foreground">
                          {resolved().template_source === "builtin"
                            ? settingText("lifecycleLockedHelp")
                            : settingText("lifecycleHelp")}
                        </p>
                      </header>
                      <div class="managed-settings-script-shell mt-4 overflow-hidden rounded-md border">
                        <Tabs class="managed-settings-script-toolbar" ariaLabel={settingText('section.lifecycle')} size="sm" activeId={scriptName()}
                          items={(['install_script', 'start_script', 'stop_script', 'uninstall_script'] as const).map(name => ({ id: name, label: settingText(name) }))}
                          onChange={name => setScriptName(name as keyof HostSettings)} features={{ indicator: { mode: 'activeBorder' } }} />
                        {/* IMPORTANT: The published editor measures its host. A
                            minimum height cannot resolve its percentage height
                            inside the content-sized settings scroll owner. */}
                        <div class="managed-settings-script-editor overflow-hidden">
                          <Show
                            when={resolved().template_source !== "builtin"}
                            fallback={
                              <pre class="h-full overflow-auto p-3 font-mono text-xs text-muted-foreground">
                                {host[scriptName()] ?? ""}
                              </pre>
                            }
                          >
                            <ErrorBoundary
                              fallback={
                                <Textarea
                                  class="h-full min-h-[22rem] font-mono text-xs"
                                  readOnly={!canEditScripts()}
                                  value={host[scriptName()] ?? ""}
                                  onInput={(event) =>
                                    canEditScripts() && updateDraft((value) => {
                                      if (value.runtime.host)
                                        value.runtime.host[scriptName()] =
                                          event.currentTarget.value;
                                    })
                                  }
                                />
                              }
                            >
                              <Suspense
                                fallback={
                                  <div class="p-4 text-xs text-muted-foreground">
                                    {settingText("editorLoading")}
                                  </div>
                                }
                              >
                                <CodeEditor
                                  path={`managed-service-${props.serviceID}-${scriptName()}.sh`}
                                  language="shell"
                                  value={host[scriptName()] ?? ""}
                                  options={{
                                    readOnly: !canEditScripts(),
                                    wordWrap: "on",
                                    minimap: { enabled: false },
                                    lineNumbers: "on",
                                  }}
                                  runtimeOptions={
                                    { profile: "editor_full" } as NonNullable<
                                      CodeEditorProps["runtimeOptions"]
                                    >
                                  }
                                  onChange={(value: string) =>
                                    canEditScripts() && updateDraft((next) => {
                                      if (next.runtime.host)
                                        next.runtime.host[scriptName()] = value;
                                    })
                                  }
                                  class="h-full"
                                />
                              </Suspense>
                            </ErrorBoundary>
                          </Show>
                        </div>
                      </div>
                    </section>
                  )}
                </Show>

                <Show when={plan()} keyed>
                  {(checked) => (
                    <section class="mt-6 max-w-4xl rounded-lg border px-4 py-3">
                      <div class="flex items-center gap-2">
                        <ManagedServiceShapingOrb running={false} />
                        <h3 class="text-xs font-semibold">
                          {settingText("preflightReady")}
                        </h3>
                      </div>
                      <p class="mt-1 text-[11px] text-muted-foreground">
                        {settingText("preflightReadyHelp")}
                      </p>
                      <div class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs" role="status">
                        <span>{(checked.changed_sections ?? []).map(checkedScope).join(' · ')}</span>
                        <span class="font-medium">{settingText(checked.requires_rebuild ? 'rebuildRequired' : 'noRebuild')}</span>
                      </div>
                      <For each={checked.risks ?? []}>
                        {(risk) => (
                          <label class="mt-3 flex cursor-pointer items-start gap-2 rounded-md border border-warning/25 bg-warning/[0.04] px-3 py-2">
                            <Checkbox disabled={!canEdit()}
                              checked={Boolean(acceptedRisks()[risk.id])}
                              onChange={(accepted) =>
                                setAcceptedRisks((current) => ({
                                  ...current,
                                  [risk.id]: accepted,
                                }))
                              }
                            />
                            <span>
                              <span class="flex items-center gap-1.5 text-xs font-medium">
                                <AlertTriangle class="h-3.5 w-3.5 text-warning" />
                                {risk.title}
                              </span>
                              <span class="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
                                {risk.description}
                              </span>
                            </span>
                          </label>
                        )}
                      </For>
                    </section>
                  )}
                </Show>
              </div>
            </div>
          )}
        </Show>
        </div><Show when={!embedded() || dirtyCount() || plan() || applying() || savingMetadata()}><div data-managed-settings-footer class="shrink-0 border-t p-3">{footer()}</div></Show></div>
      </HostedSettingsPanel>
      <DirectoryPicker
        open={props.open && pickerOpen()}
        onOpenChange={setPickerOpen}
        {...picker}
        initialPath="/"
        title={settingText("selectDirectory")}
        confirmText={settingText("choose")}
        cancelText={settingText("cancel")}
        onSelect={(path) => {
          const target = pickerTarget();
          if (!target) return;
          updateContainer((value) => {
            const mount = value.mounts?.find(
              (item) => item.resource_id === target.resourceID,
            );
            if (mount) mount.source = path;
          });
          setPickerOpen(false);
        }}
      />
    </>
  );
}
