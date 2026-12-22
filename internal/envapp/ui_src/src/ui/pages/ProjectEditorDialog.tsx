import { batch, createSignal, createUniqueId, Show } from 'solid-js';
import { Button, Checkbox, Input, Textarea } from '@floegence/floe-webapp-core/ui';
import { roleModelText } from '../i18n/locales/projectExecution';
import { ProjectDirectoryPicker } from './ProjectPicker';
import { FileText, FolderOpen } from '@floegence/floe-webapp-core/icons';
import { useEnvFilesystemPicker } from '../services/filesystemPicker';
import { automationStudioMessages } from '../automation/automationStudioMessages';
import { useI18n, type EnvAppTranslationKey } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';
import { RoleMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import { RoleModelFields, roleModels, type RoleModels } from './ProjectWorkerCatalog';
import { ProjectAvatarPicker } from './ProjectAvatarPicker';
import { ProjectRoleExtensions, type RoleExtensions } from './ProjectRoleExtensions';
import { ProjectRoleTemplates, type RoleTemplate, type RoleTemplateID } from './ProjectRoleTemplates';

export type ProjectEditTarget =
  | { kind: 'create'; projectID: string }
  | { kind: 'project'; projectID: string; name: string; description: string }
  | { kind: 'role'; projectID: string; role?: RoleExtensions & ProjectRoleIdentity & { soul: string; models?: RoleModels } }
  | { kind: 'repository'; projectID: string };

export function ProjectEditorDialog(props: {
  currentModel?: string;
  lockedAgent?: string;
  canConfigure?: boolean;
  target: ProjectEditTarget;
  open: boolean;
  busy: boolean;
  failed: boolean;
  shared?: RoleExtensions;
  close: () => void;
  dismissed: () => void;
  save: (action: string, fields: Record<string, unknown>, method?: string) => Promise<boolean>;
}) {
  const i18n = useI18n();
  const target = props.target;
  const role = target.kind === 'role' ? target.role : undefined;
  const displayName = useProjectRoleName();
  const initialName = displayName(role);
  const [name, setName] = createSignal(target.kind === 'project' ? target.name : initialName);
  const [avatar, setAvatar] = createSignal(role?.avatar ?? '');
  const [greeting, setGreeting] = createSignal(role?.greeting ?? '');
  const [disabled, setDisabled] = createSignal(!!role?.disabled);
  const [content, setContent] = createSignal(
    target.kind === 'project' ? target.description : target.kind === 'role' ? (target.role?.soul ?? '') : '',
  );
  type Patch = RoleExtensions & { models?: RoleModels };
  const [patch, setPatch] = createSignal<Patch>({});
  const initial = roleModels(role);
  const unavailableDefault = !role && props.lockedAgent && props.lockedAgent !== 'redi';
  const settings = () => patch().models ?? (unavailableDefault ? { ...initial, worker_agent_id: '' } : initial);
  const unbound = () => !!role?.worker_agents?.length && !initial.worker_agent_id && !patch().worker_agents;
  const agentChanged = () => settings().worker_agent_id !== initial.worker_agent_id;
  const creatingRole = target.kind === 'role' && !role;
  const [template, setTemplate] = createSignal<RoleTemplateID>('blank');
  const drafts = new Map<RoleTemplateID, Omit<RoleTemplate, 'id'> & { patch: Patch }>();
  function chooseTemplate(next: RoleTemplate) {
    drafts.set(template(), { name: name(), soul: content(), avatar: avatar(), greeting: greeting(), patch: patch() });
    const draft = drafts.get(next.id) ?? { ...next, patch: {} };
    batch(() => {
      setTemplate(next.id);
      setName(draft.name);
      setAvatar(draft.avatar);
      setGreeting(draft.greeting);
      setContent(draft.soul);
      setPatch(draft.patch);
    });
  }
  const [picking, setPicking] = createSignal(false);
  const picker = target.kind === 'repository' ? useEnvFilesystemPicker() : undefined;
  const chooseDirectory = () => automationStudioMessages[i18n.locale()].chooseDirectory;
  const formID = createUniqueId();
  const [writing, setWriting] = createSignal(false);
  const writingLabel = () => roleModelText[i18n.locale()][writing() ? 'restore' : 'expand'];
  let expandButton: HTMLButtonElement | undefined;
  function toggleWriting() {
    setWriting(!writing());
    if (writing()) document.getElementById(formID + '-content')?.focus({ preventScroll: true });
    else expandButton?.focus({ preventScroll: true });
  }
  const metadata = target.kind === 'create' || target.kind === 'project';
  const title: EnvAppTranslationKey =
    target.kind === 'create'
      ? 'projects.create'
      : target.kind === 'project'
        ? 'projects.editProject'
        : target.kind === 'role'
          ? target.role
            ? 'projects.editRole'
            : 'projects.addRole'
          : 'projects.addRepo';
  const submitLabel = title === 'projects.editProject' || title === 'projects.editRole' ? 'common.actions.save' : title;
  const valid = () =>
    !!name().trim() &&
    (metadata || !!content().trim()) &&
    (!agentChanged() || !settings().worker_agent_id || settings().worker_agent_id === 'redi' || !!settings().worker_model);
  function submit() {
    if (!props.open || props.busy || !valid()) return;
    const fields = { name: role && name().trim() === initialName ? role.name : name().trim() };
    if (
      role &&
      patch().models &&
      !agentChanged() &&
      !role.disabled &&
      fields.name === role.name &&
      greeting().trim() === (role.greeting ?? '') &&
      content() === role.soul &&
      avatar() === (role.avatar ?? '') &&
      disabled() === !!role.disabled &&
      Object.keys(patch()).length === 1
    ) {
      void props.save('roles/' + role.id, { models: settings() }, 'PATCH');
      return;
    }
    if (metadata)
      void props.save('', { ...fields, description: content().trim() }, target.kind === 'create' ? 'POST' : 'PATCH');
    else if (target.kind === 'repository') void props.save('repositories', { ...fields, path: content().trim() });
    else
      void props.save(
        role ? `roles/${role.id}` : 'roles',
        {
          ...fields,
          soul: content(),
          ...patch(),
          ...(agentChanged() ? { worker_agents: settings().worker_agent_id ? [settings().worker_agent_id] : [] } : {}),
          ...(avatar() !== (role?.avatar ?? '') ? { avatar: avatar() } : {}),
          ...(greeting().trim() !== (role?.greeting ?? '') ? { greeting: greeting().trim() } : {}),
          ...(role && !role.manager && disabled() !== !!role.disabled ? { disabled: disabled() } : {}),
        },
        role ? 'PATCH' : 'POST',
      );
  }
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open && !props.busy) props.close();
      }}
      onPresenceChange={(present) => {
        if (!present && !props.open) props.dismissed();
      }}
      title={i18n.t(title)}
      closeLabel={i18n.t('common.actions.close')}
      class={target.kind === 'role' ? 'pr-profile-dialog ' + (creatingRole ? 'max-w-5xl' : 'max-w-4xl') : 'max-w-md'}
      contentClass={target.kind === 'role' ? 'pr-profile-content' : undefined}
      onKeyDown={(event) => {
        if (writing() && event.key === 'Escape' && !event.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          toggleWriting();
        }
      }}
      escapeKeyPhase={writing() ? 'bubble' : undefined}
      footer={
        <>
          <Button
            size="sm"
            variant="outline"
            class={redevenSurfaceRoleClass('control')}
            disabled={props.busy}
            onClick={props.close}
          >
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button size="sm" type="submit" form={formID} disabled={!valid() || props.busy} loading={props.busy}>
            {i18n.t(submitLabel)}
          </Button>
        </>
      }
    >
      <form
        id={formID}
        classList={{ 'pr-role-editor': target.kind === 'role', 'pr-role-create': creatingRole, 'pr-writing': writing() }}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        aria-busy={props.busy}
      >
        <fieldset disabled={props.busy} class="min-w-0">
          {creatingRole && <ProjectRoleTemplates selected={template()} disabled={props.busy} choose={chooseTemplate} />}
          <div class="pr-definition">
            <div classList={{ 'pr-role-identity': target.kind === 'role' }}>
              {target.kind === 'role' && <ProjectAvatarPicker manager={role?.manager} value={avatar()} change={setAvatar} />}
              <div>
                <label class="mb-1 block text-xs font-medium" for={`${formID}-name`}>
                  {i18n.t('projects.name')}{' '}
                  <span aria-hidden="true" class="text-destructive">
                    *
                  </span>
                </label>
                <Input
                  id={`${formID}-name`}
                  aria-label={i18n.t('projects.name')}
                  data-floe-autofocus
                  required
                  maxlength={160}
                  size="sm"
                  value={name()}
                  onInput={(event) => setName(event.currentTarget.value)}
                />
              </div>
              <Show when={target.kind === 'role'}>
                <div>
                  <label class="mb-1 block text-xs font-medium" for={formID + '-greeting'}>
                    {i18n.t('projectIntro.label')}
                  </label>
                  <Input
                    id={formID + '-greeting'}
                    size="sm"
                    maxlength={240}
                    value={greeting()}
                    onInput={(event) => setGreeting(event.currentTarget.value)}
                    placeholder={i18n.t(role?.manager ? 'projectIntro.manager' : 'projectIntro.specialist')}
                    title={greeting() || i18n.t(role?.manager ? 'projectIntro.manager' : 'projectIntro.specialist')}
                  />
                </div>
              </Show>
            </div>
            <div class="pr-definition-body">
              <div classList={{ 'pr-soul-header': target.kind === 'role' }}>
                <label class="mb-1 block text-xs font-medium" for={`${formID}-content`}>
                  {target.kind === 'role' && <FileText size={15} aria-hidden="true" />}
                  {i18n.t(metadata ? 'projects.description' : target.kind === 'role' ? 'projects.soul' : 'projects.path')}
                  <Show when={!metadata}>
                    {' '}
                    <span aria-hidden="true" class="text-destructive">
                      *
                    </span>
                  </Show>
                </label>
                {target.kind === 'role' && (
                  <button
                    ref={expandButton}
                    type="button"
                    class="pr-expand-soul"
                    aria-expanded={writing()}
                    aria-controls={formID + '-content'}
                    onClick={toggleWriting}
                  >
                    {writingLabel()}
                  </button>
                )}
              </div>
              <Show
                when={target.kind !== 'repository'}
                fallback={
                  <div class="flex min-w-0 items-center gap-1.5">
                    <div class="min-w-0 flex-1">
                      <Input
                        id={`${formID}-content`}
                        size="sm"
                        class="font-mono"
                        required
                        value={content()}
                        onInput={(event) => setContent(event.currentTarget.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={chooseDirectory()}
                      title={chooseDirectory()}
                      onClick={() => setPicking(true)}
                    >
                      <FolderOpen size={15} />
                    </Button>
                  </div>
                }
              >
                <Textarea
                  id={`${formID}-content`}
                  rows={target.kind === 'role' ? 9 : 3}
                  class={target.kind === 'role' ? 'font-mono' : undefined}
                  required={target.kind === 'role'}
                  placeholder={
                    creatingRole
                      ? i18n.t('projectTemplates.placeholder')
                      : target.kind === 'create'
                        ? i18n.t('projectKickoff.brief')
                        : undefined
                  }
                  value={content()}
                  onInput={(event) => setContent(event.currentTarget.value)}
                />
              </Show>
            </div>
            <Show when={target.kind === 'create'}>
              <div class="pr-create-intro">
                <RoleMark manager greeting />
                <span>{i18n.t('projectKickoff.create', { role: i18n.t('projectManager.name') })}</span>
              </div>
            </Show>
            <Show when={role && !role.manager}>
              <div class="pr-choice pr-disable-role">
                <label for={`${formID}-disabled`}>{i18n.t('projectManager.disable')}</label>
                <Checkbox id={`${formID}-disabled`} checked={disabled()} onChange={setDisabled} />
              </div>
            </Show>
          </div>
          {target.kind === 'role' && (
            <ProjectRoleExtensions
              project={target.projectID}
              shared={props.shared}
              value={{ ...target.role, ...patch() }}
              before={
                <RoleModelFields
                  project={target.projectID}
                  value={settings()}
                  original={role?.models}
                  unbound={unbound()}
                  current={props.currentModel}
                  locked={props.lockedAgent}
                  disabled={props.busy || props.canConfigure === false}
                  change={(models, grant) =>
                    setPatch((current) => ({
                      ...current,
                      models,
                      ...(grant && unbound()
                        ? { worker_agents: models.worker_agent_id ? [models.worker_agent_id] : [] }
                        : {}),
                    }))
                  }
                />
              }
              change={(delta) => setPatch((current) => ({ ...current, ...delta }))}
            />
          )}
        </fieldset>
        <Show when={props.failed}>
          <p role="alert" class="mt-3 text-xs text-destructive">
            {i18n.t('projects.writeFailed')}
          </p>
        </Show>
      </form>
      {picker && (
        <ProjectDirectoryPicker
          {...picker}
          open={props.open && picking()}
          onOpenChange={setPicking}
          initialPath={content().trim() || undefined}
          title={chooseDirectory()}
          confirmText={i18n.t('common.actions.confirm')}
          cancelText={i18n.t('common.actions.cancel')}
          onSelect={(directory) => {
            if (!props.open || props.busy) return;
            setContent(directory);
            if (!name().trim()) setName(directory.split('/').filter(Boolean).at(-1) ?? '');
            setPicking(false);
          }}
        />
      )}
    </Dialog>
  );
}
