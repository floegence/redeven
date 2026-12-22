import { createMemo, createUniqueId, For, Show } from 'solid-js';
import { Check } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { ENV_APP_FLOATING_LAYER } from '../utils/envAppLayers';
import { ProjectSelect } from './ProjectChrome';
import { RoleMark, specialistIcons } from './ProjectIdentity';

const presets = ['blank', ...specialistIcons] as const;
export type RoleTemplateID = typeof presets[number];
export type RoleTemplate = { id: RoleTemplateID; name: string; avatar: string; soul: string; greeting: string };

export function ProjectRoleTemplates(props: {
  selected: RoleTemplateID;
  disabled: boolean;
  choose: (template: RoleTemplate) => void;
}) {
  const i18n = useI18n();
  const group = createUniqueId();
  const options = createMemo(() => presets.map(id => ({
    value: id, avatar: id === 'blank' ? '' : id, label: i18n.t(id === 'blank' ? 'projectTemplates.blank' : `projectTemplates.${id}.name`),
  })));
  function choose(value: string) {
    const option = options().find(entry => entry.value === value);
    if (!option || props.disabled || option.value === props.selected) return;
    const id = option.value;
    props.choose({
      id, avatar: option.avatar, name: id === 'blank' ? '' : option.label,
      greeting: id === 'blank' ? '' : i18n.t(`projectIntro.${id}`),
      soul: id === 'blank' ? '' : `${i18n.t(`projectTemplates.${id}.soul`)}\n\n${i18n.t('projectTemplates.handoff')}`,
    });
  }
  const mark = (avatar: string) => <RoleMark avatar={avatar} />;
  const optionMark = (value: string) => mark(options().find(entry => entry.value === value)?.avatar ?? '');
  return <div class="pr-template-picker">
    <fieldset class="pr-template-list">
      <legend>{i18n.t('projectTemplates.title')}</legend>
      <For each={options()}>{option => <label>
        <input type="radio" name={group} checked={props.selected === option.value} value={option.value} onChange={() => choose(option.value)} />
        {mark(option.avatar)}<span>{option.label}</span>
        <Show when={props.selected === option.value}><Check size={15} class="pr-template-check" /></Show>
      </label>}</For>
    </fieldset>
    <div class="pr-template-compact">
      <span id={group}>{i18n.t('projectTemplates.title')}</span>
      <div class="pr-template-control">
        <ProjectSelect ariaLabelledBy={group} value={props.selected} options={options()} disabled={props.disabled}
          onChange={choose} zIndex={ENV_APP_FLOATING_LAYER.productModal + 1} popupClass="pr-template-menu"
          renderOption={option => <span class="pr-template-option">{optionMark(option.value)}{option.label}</span>} />
        <span class="pr-picker-mark" aria-hidden="true">{optionMark(props.selected)}</span>
      </div>
    </div>
  </div>;
}
