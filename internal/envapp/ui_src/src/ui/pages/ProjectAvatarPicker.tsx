import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js';
import { Button, Input, SegmentedControl } from '@floegence/floe-webapp-core/ui';
import { Check, ChevronRight, Search, X } from '@floegence/floe-webapp-core/icons';
import { Dices } from 'lucide-solid';
import { useI18n } from '../i18n';
import { Dialog } from '../primitives/EnvAppModal';
import { avatarCollection, avatarIDs, companions, portraitIDs, portraitThemes, roleAvatar, RoleMark, specialistIcons, styledAvatar, type AvatarCollection, type AvatarStyle } from './ProjectIdentity';

function randomPortrait(current: string, collection = avatarCollection(current)) {
  const others = avatarIDs[collection].filter(id => id !== current);
  return others[Math.floor(Math.random() * others.length)];
}

function stepSegment(event: KeyboardEvent & {currentTarget: HTMLDivElement}) {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role=radio]'));
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length;
  buttons[next].click();
  buttons[next].focus();
}

export function ProjectAvatarPicker(props: {
  manager?: boolean; value: string; change: (value: string) => void;
}) {
  const i18n = useI18n();
  const group = createUniqueId();
  const [open, setOpen] = createSignal(false);
  const [preview, setPreview] = createSignal('');
  const [style, setStyle] = createSignal<AvatarStyle>('clay');
  const [collection, setCollection] = createSignal<AvatarCollection>('people');
  const [query, setQuery] = createSignal('');
  let gallery: HTMLDivElement | undefined;
  let galleryTrigger: HTMLButtonElement | undefined;
  let search: HTMLInputElement | undefined;
  const sections = createMemo(() => ({
    people: [
      { title: i18n.t('projectAvatars.icons'), items: [
        { value: props.manager ? 'redi' : '', label: i18n.t('projectManager.default') },
        ...(props.manager ? [{value:'manager', label:i18n.t('projectManager.name')}] : []),
        ...specialistIcons.map(value => ({value, label: i18n.t(`projectTemplates.${value}.name`)})),
      ] },
      ...portraitThemes.map(([key, names], row) => ({
        title: i18n.t(`projectAvatars.${key}`),
        items: names.map((name, col) => ({value: portraitIDs[row * 10 + col], label: i18n.t(`projectPortraits.${name}`)})),
      })),
    ],
    animals: friendSection('animals'),
    objects: friendSection('objects'),
  }));
  function friendSection(key: keyof typeof companions) {
    return [{title:'', items:companions[key].map((name,index) => ({value:avatarIDs[key][index], label:i18n.t(`projectFriends.${name}`)}))}];
  }
  const labels = createMemo(() => new Map(Object.values(sections()).flat().flatMap(section => section.items.map(item => [item.value, item.label] as const))));
  const filtered = createMemo(() => {
    const term = query().trim().toLocaleLowerCase();
    const entries = sections()[collection()];
    if (!term) return entries;
    return entries.map(section => ({...section, items: section.items.filter(item =>
      `${section.title} ${item.label}`.toLocaleLowerCase().includes(term),
    )})).filter(section => section.items.length);
  });
  const current = createMemo(() => roleAvatar(props.value, props.manager));
  const searchLabel = () => i18n.t(collection() === 'people' ? 'projectAvatars.search' : 'projectGallery.search');
  function chooseCollection(value: string) {
    if (value !== 'people' && value !== 'animals' && value !== 'objects') return;
    setCollection(value);
    filter('');
    queueMicrotask(revealSelection);
  }
  function showGallery(event: MouseEvent & {currentTarget: HTMLButtonElement}) {
    galleryTrigger = event.currentTarget;
    setPreview(current().id);
    setStyle(current().style);
    chooseCollection(avatarCollection(current().id));
    setOpen(true);
  }
  function filter(value: string) {
    setQuery(value);
    if (gallery) gallery.scrollTop = 0;
  }
  function revealSelection() {
    const input = gallery?.querySelector<HTMLInputElement>('input:checked');
    input?.scrollIntoView({block:'nearest', inline:'nearest'});
  }
  function navigate(event: KeyboardEvent) {
    if (!gallery || !['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const inputs = Array.from(gallery.querySelectorAll('input'));
    const index = inputs.indexOf(event.target as HTMLInputElement);
    if (index < 0) return;
    event.preventDefault();
    const adjacent = event.key === 'ArrowUp' ? inputs.slice(0,index).reverse() : inputs.slice(index + 1);
    let input = event.key === 'Home' ? inputs[0] : event.key === 'End' ? inputs.at(-1) : undefined;
    if (!input) {
      const origin = inputs[index].getBoundingClientRect();
      let row: number | undefined;
      let distance = Infinity;
      for (const item of adjacent) {
        const {top, left} = item.getBoundingClientRect();
        if (top === origin.top) continue;
        row ??= top;
        if (top !== row) break;
        if (Math.abs(left - origin.left) < distance) {
          distance = Math.abs(left - origin.left);
          input = item;
        }
      }
    }
    if (!input) return;
    setPreview(input.value);
    input.focus({preventScroll:true});
    revealSelection();
  }
  return <div class="pr-avatar-field" role="group" aria-label={i18n.t('projectManager.avatar')}>
    <button type="button" class="pr-avatar-trigger" aria-haspopup="dialog" aria-label={i18n.t('projectAvatars.choose')}
      onClick={showGallery}>
      <RoleMark avatar={props.value} manager={props.manager} />
      <span><strong>{i18n.t('projectAvatars.choose')}</strong><small aria-live="polite">{labels().get(current().id)}</small></span>
      <ChevronRight size={14} />
    </button>
    <Button type="button" size="sm" variant="ghost" title={i18n.t('projectAvatars.random')} aria-label={i18n.t('projectAvatars.random')}
      onClick={() => props.change(styledAvatar(randomPortrait(current().id),current().style))}><Dices size={17} /></Button>
    <Dialog open={open()} onOpenChange={setOpen} title={i18n.t('projectAvatars.choose')} closeLabel={i18n.t('common.actions.close')}
      class="pr-avatar-dialog" contentClass="pr-avatar-body" escapeKeyPhase="bubble" onPresenceChange={visible => {
        if (visible) queueMicrotask(revealSelection);
        else if (galleryTrigger) {
          const trigger = galleryTrigger;
          galleryTrigger = undefined;
          queueMicrotask(() => { if (document.activeElement === document.body) trigger.focus({preventScroll:true}); });
        }
      }}
      footer={<>
        <Button size="sm" variant="outline" type="button" onClick={() => setOpen(false)}>{i18n.t('common.actions.cancel')}</Button>
        <Button size="sm" type="button" onClick={() => {props.change(styledAvatar(preview(),style())); setOpen(false);}}>{i18n.t('common.actions.confirm')}</Button>
      </>}>
      <div class="pr-gallery">
        <div class="pr-gallery-preview">
          <RoleMark avatar={styledAvatar(preview(),style())} manager={props.manager} preview />
          <div class="pr-gallery-identity">
            <strong aria-live="polite">{labels().get(preview())}</strong>
            <SegmentedControl size="sm" role="radiogroup" aria-label={i18n.t('projectGallery.style')} value={style()} onKeyDown={stepSegment}
              onChange={value => setStyle(value === 'pixel' ? 'pixel' : 'clay')}
              options={[{value:'clay',label:i18n.t('projectGallery.clay')},{value:'pixel',label:i18n.t('projectGallery.pixel')}]} />
          </div>
          <Button type="button" size="sm" variant="outline" aria-label={i18n.t('projectAvatars.random')} title={i18n.t('projectAvatars.random')} onClick={() => {filter(''); setPreview(randomPortrait(preview(), collection())); queueMicrotask(revealSelection);}}>
            <Dices size={16} /><span class="pr-shuffle-label">{i18n.t('projectAvatars.random')}</span>
          </Button>
        </div>
        <div class="pr-gallery-tools">
          <SegmentedControl size="md" role="radiogroup" aria-label={i18n.t('projectGallery.collection')} value={collection()} onChange={chooseCollection} onKeyDown={stepSegment}
            options={(['people','animals','objects'] as const).map(value => ({value,label:i18n.t(`projectGallery.${value}`)}))} />
          <div class="pr-avatar-search">
            <Input ref={search} size="sm" leftIcon={<Search size={15} />} value={query()} aria-label={searchLabel()}
              placeholder={searchLabel()} onInput={event => filter(event.currentTarget.value)}
              onKeyDown={event => {
                if (event.isComposing) return;
                if (event.key === 'Escape' && query()) {event.preventDefault(); event.stopPropagation(); filter('');}
                if (event.key === 'ArrowDown') {event.preventDefault(); gallery?.querySelector('input')?.focus();}
              }} />
            <Show when={query()}><button type="button" aria-label={i18n.t('projectAvatars.clear')} onClick={() => {filter(''); search?.focus();}}><X size={14} /></button></Show>
          </div>
        </div>
        <div ref={gallery} class="pr-gallery-scroll" data-collection={collection()} role="radiogroup" aria-label={i18n.t('projectManager.avatar')} onKeyDown={navigate}>
          <For each={filtered()} fallback={<p role="status">{i18n.t(collection() === 'people' ? 'projectAvatars.empty' : 'projectGallery.empty')}</p>}>{section => <section>
            <Show when={section.title}><h3>{section.title}</h3></Show>
            <div class="pr-gallery-grid">
              <For each={section.items}>{item => <label title={item.label}>
                <input type="radio" name={group} checked={item.value === preview()} value={item.value} aria-label={item.label}
                  data-floe-autofocus={item.value === preview() ? '' : undefined} onChange={() => setPreview(item.value)} />
                <RoleMark avatar={styledAvatar(item.value,style())} manager={props.manager} />
                <span>{item.label}</span>
                <Show when={item.value === preview()}><Check class="pr-gallery-tick" size={16} /></Show>
              </label>}</For>
            </div>
          </section>}</For>
        </div>
      </div>
    </Dialog>
  </div>;
}
