import { For, Match, Show, Switch, createMemo } from 'solid-js';
import { Circle, CircleAlert, CircleHelp, CirclePause, CircleX, Clock, Inbox, MessageCircleMore, Orbit, ShieldCheck } from 'lucide-solid';
import { CheckCircle, Cpu } from '@floegence/floe-webapp-core/icons';
import type { TerminalAgentCliIdentity } from '@floegence/floeterm-terminal-web/sessions';
import { TerminalAgentGlyph } from '../widgets/TerminalAgentGlyph';
import { useI18n } from '../i18n';
import { RediIcon } from '../../../../../flower_ui/src/icons/RediIcon';
import { ProjectManagerRedi } from '../icons/ProjectManagerRedi';
import type { RediScene } from '../../../../../flower_ui/src/icons/rediScene';

export type ProjectRoleIdentity = { id: string; name: string; manager?: boolean; avatar?: string; disabled?: boolean; greeting?: string };

export function useProjectRoleName() {
  const i18n = useI18n();
  return (role?: ProjectRoleIdentity) => role?.manager && (role.name === 'Manager Redi' || role.name === 'Project Manager')
    ? i18n.t('projectManager.name') : role?.name ?? '';
}

export function ProjectRunActivity() {
  return <span class="pr-running pr-equalizer" aria-hidden="true"><i/><i/><i/></span>;
}

export function ProjectWorkerStatusIcon(props: { state: string }) {
  return <Switch fallback={<CircleHelp size={14} />}>
    <Match when={props.state === 'waiting_user'}><MessageCircleMore size={14}/></Match>
    <Match when={props.state === 'waiting_approval'}><ShieldCheck size={14}/></Match>
    <Match when={props.state === 'open'}><Circle size={13}/></Match>
    <Match when={props.state === 'running'}><ProjectRunActivity /></Match>
    <Match when={props.state === 'verified' || props.state === 'completed'}><CheckCircle size={14} /></Match>
    <Match when={props.state === 'review'}><Inbox size={14} /></Match>
    <Match when={props.state === 'failed'}><CircleAlert size={14} /></Match>
    <Match when={props.state === 'cancelled'}><CircleX size={14} /></Match>
    <Match when={props.state === 'interrupted'}><CirclePause size={14} /></Match>
    <Match when={props.state === 'accepted' || props.state === 'queued'}><Clock size={14} /></Match>
  </Switch>;
}

export function ProjectWorkerMark(props: { agent: string }) {
  const identity = (): TerminalAgentCliIdentity | undefined => {
    const agent = props.agent;
    if (agent === 'claude_code') return 'claude';
    if (agent === 'codex' || agent === 'pi' || agent === 'opencode') return agent;
  };
  return <Show when={identity()} fallback={props.agent === 'redi' ? <RediIcon size={16} /> : props.agent === 'antigravity' ? <Orbit size={16} aria-hidden="true" /> : <Cpu size={15} />}>
    {agent => <TerminalAgentGlyph identity={agent()} class="size-4" />}
  </Show>;
}

export const specialistIcons = ['architect', 'fullstack', 'mobile', 'operations', 'quality', 'product', 'design'] as const;
type SpecialistIcon = typeof specialistIcons[number];
const legacyIcons = new Map<string, SpecialistIcon>([
  ['iris','architect'], ['bloom','fullstack'], ['aster','mobile'], ['poppy','operations'],
  ['daisy','quality'], ['cosmos','product'], ['lotus','design'],
]);

export const portraitThemes = [
  ['planning', ['roadmap', 'requirements', 'research', 'coordination', 'lead', 'scrum', 'delivery', 'strategy', 'documentation', 'localization']],
  ['engineering', ['frontend', 'backend', 'api', 'systems', 'desktop', 'game', 'embedded', 'review', 'build', 'integration']],
  ['client', ['ios', 'android', 'crossplatform', 'watch', 'tablet', 'miniapp', 'notifications', 'maps', 'multimedia', 'browser']],
  ['infra', ['cloud', 'sre', 'database', 'cluster', 'network', 'devops', 'shell', 'containers', 'release', 'backup']],
  ['quality', ['manual', 'testing', 'debugging', 'load', 'compatibility', 'accessibility', 'reliability', 'privacy', 'identity', 'compliance']],
  ['data', ['analysis', 'modeling', 'warehouse', 'pipeline', 'bi', 'governance', 'visualization', 'stream', 'search', 'experiment']],
  ['intelligence', ['agent', 'ml', 'vision', 'speech', 'language', 'knowledge', 'training', 'inference', 'evaluation', 'robotics']],
  ['creative', ['interface', 'interaction', 'prototype', 'brand', 'illustration', 'motion', 'threeD', 'photography', 'video', 'sound']],
  ['growth', ['marketing', 'community', 'content', 'seo', 'ads', 'social', 'acquisition', 'events', 'partnership', 'sales']],
  ['business', ['support', 'success', 'finance', 'legal', 'hiring', 'education', 'purchasing', 'inventory', 'logistics', 'office']],
] as const;

const portraits = portraitThemes.flatMap(([, names]) => [...names]);
export const portraitIDs = portraits.map((_, index) => 'portrait-' + String(index + 1).padStart(3, '0'));
export const companions = {
  animals: ['cat','corgi','redPanda','rabbit','bear','fox','koala','penguin','tiger','sheep','panda','frog','otter','elephant','hamster','owl','bee','octopus','dinosaur','capybara'],
  objects: ['toast','coffee','donut','strawberry','rice','boba','lemon','avocado','cupcake','popsicle','computer','clock','bulb','camera','book','plant','cloud','star','rocket','mushroom'],
} as const;
export type AvatarCollection = 'people' | keyof typeof companions;
export type AvatarStyle = 'clay' | 'pixel';
export const avatarIDs = {
  people: portraitIDs,
  animals: companions.animals.map((_, index) => `animal-${String(index + 1).padStart(2,'0')}`),
  objects: companions.objects.map((_, index) => `object-${String(index + 1).padStart(2,'0')}`),
};

const sheets = import.meta.glob<string>('../icons/project-portraits/*.webp', {eager:true, import:'default'});
const roles = ['manager', ...specialistIcons, 'custom'];
const tiles = new Map<string, {name:string; sheet:string; index:number; collection:AvatarCollection}>();
for (const collection of ['people','animals','objects'] as const) {
  const names = collection === 'people' ? portraits : companions[collection];
  avatarIDs[collection].forEach((id, index) => tiles.set(id, {
    name:names[index], collection, index:index % 25,
    sheet:collection === 'people' ? `people-${Math.floor(index / 25) + 1}` : collection,
  }));
}

export function avatarCollection(id: string): AvatarCollection {
  return tiles.get(id)?.collection ?? 'people';
}

export function styledAvatar(id: string, style: AvatarStyle) {
  if (id === 'redi') return '';
  if (id === 'manager') return `${style}-default`;
  return style === 'pixel' ? `pixel-${id || 'default'}` : id;
}

export function roleAvatar(value = '', manager = false): {id:string; style:AvatarStyle} {
  if (manager && (value === 'clay-default' || value === 'pixel-default')) {
    return {id:'manager', style:value === 'pixel-default' ? 'pixel' : 'clay'};
  }
  const id = legacyIcons.get(value) ?? value.replace(/^pixel-/, '');
  const valid = tiles.has(id) || specialistIcons.some(icon => icon === id);
  if (manager && !valid) return {id:'redi', style:'pixel'};
  return {
    id: valid ? id : '',
    style: value === 'pixel-default' || (valid && value.startsWith('pixel-')) ? 'pixel' : 'clay',
  };
}

export function RoleMark(props: { manager?: boolean; avatar?: string; scene?: RediScene; greeting?: boolean; preview?: boolean }) {
  const avatar = createMemo(() => roleAvatar(props.avatar, props.manager));
  const tile = createMemo(() => tiles.get(avatar().id));
  const name = () => tile()?.name ?? (avatar().id || 'custom');
  const background = createMemo(() => {
    const {id, style} = avatar();
    if (id === 'redi') return;
    const portrait = tile();
    const index = portrait?.index ?? roles.indexOf(name());
    const columns = portrait ? 5 : 3;
    const rows = portrait && portrait.collection !== 'people' ? 4 : columns;
    const source = sheets[`../icons/project-portraits/${style}-${portrait?.sheet ?? 'roles'}.webp`];
    return {
      'background-image': `url("${source}")`,
      'background-size': `${columns * 100}% ${rows * 100}%`,
      'background-position': `${index % columns * 100 / (columns - 1)}% ${Math.floor(index / columns) * 100 / (rows - 1)}%`,
    };
  });
  return <span class="pr-role-mark" data-icon={name()} data-style={avatar().id === 'redi' ? undefined : avatar().style} aria-hidden="true"
    data-portrait={tile() ? props.avatar : undefined} style={background()}>
    <Show when={avatar().id === 'redi'}><ProjectManagerRedi scene={props.scene} greeting={props.greeting} preview={props.preview} /></Show>
  </span>;
}

const contours = Array.from({length: 19}, (_, index) => index);

export function ProjectLandscape() {
  return <svg class="pr-landscape" viewBox="0 0 460 180" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
    <g class="pr-contours" stroke-width=".85">
      <For each={contours}>{index => <>
        <path vector-effect="non-scaling-stroke" transform={`translate(292 82) scale(${0.14 + index * .079} ${.12 + index * .071})`}
          d="M-107 1C-91-18-56-10-44-37S4-63 46-50S81-27 79-5S133 25 91 42S41 31 16 51S-22 91-61 72S-74 46-99 33Q-128 20-107 1Z" />
        <path vector-effect="non-scaling-stroke" transform={`translate(100 82) scale(${.09 + index * .067} ${.09 + index * .072})`}
          d="M-52-17C-14-21-30-66 13-56S50-33 40-10S78 23 33 41S4 72-47 48S-55 34-75 18Q-104-10-52-17Z" />
      </>}</For>
    </g>
    <g class="pr-survey" stroke-width=".9"><path d="M73 55h8m-4-4v8m52 70h8m-4-4v8m31-86h8m-4-4v8m177 77h8m-4-4v8m27-52h8m-4-4v8" /></g>
    <path class="pr-route" d="M102 105C134 110 137 77 166 85S204 134 236 121S237 90 260 83Q269 80 292 82" stroke-dasharray="3.5 5" stroke-width="1.9" />
    <g stroke-width="1.8" fill="var(--background)"><circle cx="102" cy="105" r="4" /><circle cx="207" cy="117" r="3.5" /><ellipse cx="292" cy="82" rx="7" ry="3.2" /></g>
    <g class="pr-flag" stroke-width="2.1">
      <path d="M292 82V30" />
      <path d="M292 32c14-11 24 9 39-.5l-2.5 11 2.5 11c-15 9.5-25-10.5-39 .5Z" fill="var(--floe-accent-ink)" />
    </g>
  </svg>;
}
