import { createUniqueId } from 'solid-js';
import { Info } from 'lucide-solid';
import { Tooltip } from '../../primitives/Tooltip';
import { useI18n, type EnvAppTranslationKey } from '../../i18n';

/** Product copy only; storage descriptions never authorize deletion. */
export function storagePartHelp(owner: string, name: string): EnvAppTranslationKey {
  if (owner === 'computer') {
    switch (name) {
      case 'keyframes': return 'storage.help.keyframes';
      case 'browser': return 'storage.help.browser';
      case 'profiles': return 'storage.help.profiles';
      case 'browser.sqlite': case 'browser.sqlite-wal': case 'browser.sqlite-shm': return 'storage.help.browserDatabase';
      case 'browser-extension': return 'storage.help.browserExtension';
    }
  }
  if (owner === 'cache' && name === 'flower-source-icons') return 'storage.iconCleanupScope';
  if (name === '.DS_Store') return 'storage.help.finder';
  return 'storage.help.ownedItem';
}

export function StorageHelp(props: { label: string; content: string; active: boolean; iconOnly?: boolean }) {
  const i18n = useI18n();
  const descriptionID = createUniqueId();
  return <Tooltip content={props.content} clickToToggle delay={120} disabled={!props.active}
    anchorClass="storage-help-anchor" class="storage-help-tooltip">
    <button type="button" class="storage-help" classList={{ 'storage-help-icon-only': props.iconOnly }}
      disabled={!props.active} aria-label={i18n.t('storage.help.about', { label: props.label })} aria-describedby={descriptionID}>
      {!props.iconOnly && <span>{props.label}</span>}<Info aria-hidden="true" />
    </button>
    <span id={descriptionID} class="sr-only">{props.content}</span>
  </Tooltip>;
}
