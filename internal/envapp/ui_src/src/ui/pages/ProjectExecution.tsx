import { createSignal, For, Show } from 'solid-js';
import { Button, Input } from '@floegence/floe-webapp-core/ui';
import { Gauge, SlidersHorizontal, Pencil, LockKeyhole } from 'lucide-solid';
import { useI18n } from '../i18n';
import { projectExecution, roleModelText } from '../i18n/locales/projectExecution';
import { ProjectWorkerMark, RoleMark, useProjectRoleName, type ProjectRoleIdentity } from './ProjectIdentity';
import { projectWorkerName, type RoleExtensions } from './ProjectRoleExtensions';
import { roleModels, useRoleModelLabel, type RoleModels } from './ProjectWorkerCatalog';

type Preference = { mode: 'auto' | 'fixed'; worker?: string };
type Role = ProjectRoleIdentity & RoleExtensions & { models?: RoleModels };
export type ExecutionPolicy = {
  default: Preference;
  roles: Record<string, Preference>;
  concurrent: number;
  per_day: number;
};
const defaults: ExecutionPolicy = { default: { mode: 'auto' }, roles: {}, concurrent: 8, per_day: 0 };
export function ProjectExecution(props: {
  current?: ExecutionPolicy;
  roles: Role[];
  busy: boolean;
  writable: boolean;
  save: (policy: ExecutionPolicy) => Promise<boolean>;
  editRole: (id: string, trigger: HTMLButtonElement) => void;
}) {
  const i18n = useI18n();
  const labels = () => projectExecution[i18n.locale()];
  const copy = () => roleModelText[i18n.locale()];
  const name = useProjectRoleName();
  const label = useRoleModelLabel();
  const [draft, edit] = createSignal<ExecutionPolicy>();
  const policy = () => draft() ?? props.current ?? defaults;
  const reset = () => edit(undefined);
  const disabled = () => !props.writable || props.busy;
  const changed = () => !!draft();
  const invalid = () => !Number.isInteger(policy().concurrent) || !Number.isInteger(policy().per_day);
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (
      !disabled() &&
      changed() &&
      !invalid() &&
      (await props.save({
        default: policy().default,
        roles: {},
        concurrent: policy().concurrent,
        per_day: policy().per_day,
      }))
    )
      reset();
  }
  return (
    <form class="pr-policy" onSubmit={save}>
      <section>
        <h2>
          <SlidersHorizontal size={16} />
          {copy().title}
        </h2>
        <div class="pr-role-models">
          <For each={props.roles}>
            {(role) => {
              const value = () => roleModels(role);
              const agent = () => value().worker_agent_id;
              return (
                <button
                  type="button"
                  class="pr-role-model"
                  disabled={disabled()}
                  aria-label={i18n.t('projects.editRole') + ' · ' + name(role)}
                  onClick={(event) => props.editRole(role.id, event.currentTarget)}
                >
                  <span class="pr-role-model-name">
                    <RoleMark manager={role.manager} avatar={role.avatar} />
                    <strong>{name(role)}</strong>
                    <Show when={role.disabled}>
                      <small>{i18n.t('projectManager.disabled')}</small>
                    </Show>
                    <Pencil size={13} />
                  </span>
                  <span class="pr-role-model-detail">
                    <small>{copy().chat}</small>
                    <span title={value().chat_model_id}>{label(value().chat_model_id) || copy().current}</span>
                  </span>
                  <span class="pr-role-model-detail">
                    <small>{copy().worker}</small>
                    <span title={value().worker_model}>
                      <Show when={agent()} fallback={role.worker_agents?.length ? copy().select : copy().none}>
                        <ProjectWorkerMark agent={agent()} />
                        {projectWorkerName(agent())} ·{' '}
                        {agent() === 'redi' ? label(value().worker_model || value().chat_model_id) || copy().current : value().worker_model || labels().agentDefault}
                      </Show>
                    </span>
                  </span>
                </button>
              );
            }}
          </For>
        </div>
        <Show when={props.current?.default.mode === 'fixed'}>
          <div class="pr-project-lock">
            <LockKeyhole size={13} />
            {projectWorkerName(props.current?.default.worker ?? '')}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled() || policy().default.mode !== 'fixed'}
              onClick={() => edit({ ...policy(), default: { mode: 'auto' }, roles: {} })}
            >
              {copy().unlock}
            </Button>
          </div>
        </Show>
      </section>
      <section>
        <h2>
          <Gauge size={16} />
          {labels().limits}
        </h2>
        <div class="pr-limits">
          <label>
            {labels().concurrent}
            <Input
              required
              type="number"
              min={1}
              max={8}
              disabled={disabled()}
              value={policy().concurrent}
              onInput={(event) => edit({ ...policy(), concurrent: event.currentTarget.valueAsNumber })}
            />
          </label>
          <label>
            {labels().starts}
            <Input
              required
              type="number"
              min={0}
              max={10000}
              disabled={disabled()}
              value={policy().per_day}
              onInput={(event) => edit({ ...policy(), per_day: event.currentTarget.valueAsNumber })}
            />
          </label>
        </div>
      </section>
      <Show when={changed() && props.writable}>
        <footer>
          <Button type="button" size="sm" variant="ghost" disabled={props.busy} onClick={reset}>
            {i18n.t('common.actions.cancel')}
          </Button>
          <Button size="sm" type="submit" disabled={invalid()} loading={props.busy}>
            {i18n.t('common.actions.save')}
          </Button>
        </footer>
      </Show>
    </form>
  );
}
