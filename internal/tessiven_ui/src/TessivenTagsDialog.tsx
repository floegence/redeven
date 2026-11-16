import { For, Show, createEffect, createSignal, on } from 'solid-js';
import { Button, Dialog, Tag } from '@floegence/floe-webapp-core/ui';
import { Plus, X } from '@floegence/floe-webapp-core/icons';
import type { Canvas, TessivenText } from './types';

export function TessivenTagsDialog(props: {
  target?: Canvas; suggestions: string[]; t: TessivenText; visible: boolean;
  canWrite: boolean; busy: boolean; error: string;
  onClose: () => void; onSave: (tags: string[]) => void;
}) {
  const [tags, setTags] = createSignal<string[]>([]);
  const [input, setInput] = createSignal('');
  const [invalid, setInvalid] = createSignal(false);
  createEffect(on(() => props.target, target => {
    setTags([...(target?.organization?.tags ?? [])]); setInput(''); setInvalid(false);
  }));
  const valid = (value: string) => value.length > 0 && Array.from(value).length <= 48 && !/\p{Cc}/u.test(value);
  const add = (value: string) => {
    const tag = value.trim();
    if (!valid(tag) || (!tags().includes(tag) && tags().length >= 12)) { setInvalid(true); return false; }
    setTags(current => current.includes(tag) ? current : [...current, tag]); setInput(''); setInvalid(false); return true;
  };
  const save = () => { if (input().trim() && !add(input())) return; props.onSave(tags()); };
  return <Dialog open={props.visible && !!props.target} onOpenChange={open => { if (!open && !props.busy) props.onClose(); }}
    title={props.t('tagsFor', { title: props.target?.title ?? '' })} closeLabel={props.t('close')} class="tessiven-tags-dialog"
    footer={<><Button variant="ghost" disabled={props.busy} onClick={props.onClose}>{props.t('cancel')}</Button>
      <Button disabled={!props.canWrite || props.busy} loading={props.busy} onClick={save}>{props.t('saveTags')}</Button></>}>
    <fieldset disabled={props.busy || !props.canWrite} class="tessiven-tag-editor">
      <div class="tessiven-edit-tags"><For each={tags()}>{tag => <Tag size="md"><span class="tessiven-edit-tag-label" title={tag}>{tag}</span><button type="button" aria-label={props.t('removeTag', { tag })} onClick={() => setTags(current => current.filter(item => item !== tag))}><X /></button></Tag>}</For></div>
      <form class="tessiven-tag-input" onSubmit={event => { event.preventDefault(); add(input()); }}>
        <input aria-label={props.t('addTag')} placeholder={props.t('addTag')} value={input()} aria-invalid={invalid() || undefined}
          onInput={event => { setInput(event.currentTarget.value); setInvalid(false); }} />
        <Button type="submit" variant="outline" disabled={!input().trim() || tags().length >= 12} aria-label={props.t('addTag')}><Plus /></Button>
      </form>
      <div class="tessiven-tag-suggestions"><For each={props.suggestions.filter(tag => !tags().includes(tag) && tag.toLocaleLowerCase().includes(input().trim().toLocaleLowerCase())).slice(0, 8)}>{tag =>
        <button type="button" disabled={tags().length >= 12} onClick={() => add(tag)}><Plus /><span title={tag}>{tag}</span></button>
      }</For></div>
    </fieldset>
    <Show when={invalid()}><p role="alert" class="tessiven-error">{props.t('tagLimits')}</p></Show>
    <Show when={props.error}><p role="alert" class="tessiven-error">{props.error}</p></Show>
  </Dialog>;
}
