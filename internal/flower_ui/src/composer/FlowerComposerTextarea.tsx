import { createEffect, onCleanup, splitProps, type JSX } from 'solid-js';
import { createFlowerComposerAutosizeController, type FlowerComposerAutosizeController } from './createFlowerComposerAutosizeController';

export function submitComposerOnEnter(event: KeyboardEvent, submit: (mode: 'steer' | 'queue') => void) {
  if (event.defaultPrevented || event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) submit(event.metaKey || event.ctrlKey ? 'queue' : 'steer');
}

export function composerQueueShortcut() {
  return /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘+Enter' : 'Ctrl+Enter';
}

type Props = Omit<JSX.TextareaHTMLAttributes<HTMLTextAreaElement>, 'ref' | 'onCompositionStart' | 'onCompositionEnd' | 'onKeyDown'> & {
  bindEditor: (element: HTMLTextAreaElement, autosize: FlowerComposerAutosizeController) => void;
  onCompositionStart?: () => void;
  onCompositionEnd?: (event: CompositionEvent & {currentTarget: HTMLTextAreaElement}) => void;
  onEditorKeyDown: (event: KeyboardEvent & {currentTarget: HTMLTextAreaElement}) => void;
};

export function FlowerComposerTextarea(props: Props) {
  const [local, attrs] = splitProps(props, ['bindEditor', 'onEditorKeyDown', 'onCompositionStart', 'onCompositionEnd']);
  let composing = false;
  return <textarea {...attrs} class="w-full flower-body-copy leading-6 text-foreground placeholder:text-muted-foreground"
    ref={element => {
      const autosize = createFlowerComposerAutosizeController(element);
      local.bindEditor(element, autosize);
      createEffect(() => { void attrs.value; autosize.schedule(); });
      onCleanup(autosize.dispose);
    }}
    onCompositionStart={() => { composing = true; local.onCompositionStart?.(); }}
    onCompositionEnd={event => { composing = false; local.onCompositionEnd?.(event); }}
    onKeyDown={event => {
      if (event.defaultPrevented || composing || event.isComposing || event.keyCode === 229) return;
      local.onEditorKeyDown(event);
    }} />;
}
