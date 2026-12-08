import { ErrorBoundary, Suspense, Show, createMemo, createSignal, lazy } from 'solid-js';
import type { CodeEditorApi, CodeEditorProps } from '@floegence/floe-webapp-core/editor';
import type { FilePreviewDescriptor } from '../utils/filePreview';
import { fileItemFromPath } from '../utils/filePreviewItem';
import { FileMarkdown } from '../file-markdown/FileMarkdown';
import { useFilePreviewContext } from './FilePreviewContext';
import { useI18n } from '../i18n';
import { useMarkdownPreviewPreferences } from '../services/markdownPreviewPreferences';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Search } from '@floegence/floe-webapp-core/icons';
import { handlePreviewSearchShortcut } from './previewSearchShortcut';
import { registerFilePreviewSearch } from './FilePreviewSearch';
import { fragmentLocation } from '../../../../../flower_ui/src/preview/fileLinkTarget';

const CodeEditor = lazy(async () => {
  const module = await import('@floegence/floe-webapp-core/editor');
  return { default: module.CodeEditor };
});

type CodeEditorOptions = NonNullable<CodeEditorProps['options']>;
type CodeEditorRuntimeOptions = CodeEditorProps['runtimeOptions'];

const PREVIEW_MONACO_INTERACTION_OPTIONS: CodeEditorOptions = {
  hover: { enabled: 'off', sticky: false },
  codeLens: false,
  inlayHints: { enabled: 'off' },
  quickSuggestions: false,
  suggestOnTriggerCharacters: false,
  parameterHints: { enabled: false },
  inlineSuggest: { enabled: false },
  dropIntoEditor: { enabled: false, showDropSelector: 'never' },
  pasteAs: { enabled: false, showPasteSelector: 'never' },
  dragAndDrop: false,
};

const EDITING_MONACO_RUNTIME_OPTIONS: CodeEditorRuntimeOptions = {
  profile: 'editor_full',
};

export interface MarkdownPreviewPaneProps {
  active?: boolean;
  surface?: 'main' | 'window';
  path: string;
  descriptor: FilePreviewDescriptor;
  location?: import('./FilePreviewContext').FilePreviewLocation;
  text: string;
  draftText?: string;
  editing?: boolean;
  onDraftChange?: (value: string) => void;
  onSelectionChange?: (selectionText: string) => void;
}

export function MarkdownPreviewPane(props: MarkdownPreviewPaneProps) {
  const i18n = useI18n();
  const filePreview = useFilePreviewContext();
  const markdownPreviewPreferences = useMarkdownPreviewPreferences();
  const [monacoFailed, setMonacoFailed] = createSignal(false);
  const [editorApi, setEditorApi] = createSignal<CodeEditorApi>();
  const find = () => {
    if (props.active === false || !props.editing) return;
    const api = editorApi();
    api?.focus();
    void api?.editor.getAction('actions.find')?.run();
  };
  const handleEditorReady = (api: CodeEditorApi) => {
    setEditorApi(api);
    api.editor.onDidDispose(() => setEditorApi(current => current === api ? undefined : current));
  };
  const hostedSearch = registerFilePreviewSearch({ show: find, enabled: () => props.active !== false && !!editorApi() }, () => !!props.editing && !monacoFailed());
  const editorValue = createMemo(() => (props.editing ? props.draftText ?? props.text : props.text));
  const resolvedLanguage = createMemo(() => props.descriptor.language ?? 'markdown');

  const editorOptions = createMemo<CodeEditorOptions>(() => ({
    ...PREVIEW_MONACO_INTERACTION_OPTIONS,
    readOnly: false,
    wordWrap: 'on' as const,
    lineNumbers: 'on' as const,
    lineNumbersMinChars: 3,
    folding: true,
    renderLineHighlight: 'line' as const,
    renderWhitespace: 'selection' as const,
  }));

  const renderMarkdownPreview = () => (
    <FileMarkdown
      active={props.active}
      content={props.text}
      filePath={props.path}
      destination={props.location}
      showToc={true}
      tocPresentation={props.surface === 'window' ? 'drawer' : 'sidebar'}
      textScalePercent={markdownPreviewPreferences.textScalePercent()}
      onTextScalePercentChange={markdownPreviewPreferences.setTextScalePercent}
      onOpenFileLink={(target) => {
        if (filePreview.openHtmlLink) return filePreview.openHtmlLink(props.path, target.href, new AbortController().signal);
        void filePreview.openPreview(fileItemFromPath(target.path), {
          reusePolicy: 'same_file_or_create',
          focus: true,
          ensureVisible: true,
          ...(target.fragment && { location: fragmentLocation(target.fragment) }),
        });
      }}
    />
  );

  const renderMonacoEditor = () => (
    <CodeEditor
      onReady={handleEditorReady}
      path={props.path}
      language={resolvedLanguage()}
      value={editorValue()}
      options={editorOptions()}
      runtimeOptions={EDITING_MONACO_RUNTIME_OPTIONS}
      onChange={(value: string) => {
        props.onDraftChange?.(value);
      }}
      onSelectionChange={(selectionText: string, _api: CodeEditorApi) => {
        props.onSelectionChange?.(selectionText);
      }}
      class="h-full"
    />
  );

  const renderEditFailureFallback = () => (
    <div class="flex h-full items-center justify-center p-4">
      <div class="max-w-md rounded-md border border-warning/20 bg-warning/10 px-4 py-3 text-[length:var(--floe-type-body)]">
        <div class="font-medium text-foreground">{i18n.t('uiCopy.editor.unavailable')}</div>
        <div class="mt-1 text-xs text-muted-foreground">
          {i18n.t('uiCopy.editor.unavailableDescription')}
        </div>
      </div>
    </div>
  );

  return (
    <div class="relative flex h-full min-h-0 flex-col overflow-hidden"
      onKeyDown={event => { if (props.active !== false) handlePreviewSearchShortcut(event); }}>
      <Show when={props.editing && !monacoFailed() && !hostedSearch}>
          <Button class="redeven-preview-search-trigger" size="sm" variant="ghost" data-redeven-preview-find aria-label={i18n.t('filePreview.findInFile')} title={i18n.t('filePreview.findInFile')} disabled={!editorApi()} onClick={find}><Search class="size-3.5" /></Button>
      </Show>

      <div class="min-h-0 flex-1 overflow-hidden">
        <Show
          when={!props.editing}
          fallback={
            <ErrorBoundary
              fallback={() => {
                queueMicrotask(() => {
                  setMonacoFailed(true);
                });
                return renderEditFailureFallback();
              }}
            >
              <Suspense fallback={
                <div class="flex h-full items-center justify-center text-[length:var(--floe-type-body)] text-muted-foreground">
                  {i18n.t('uiCopy.editor.loading')}
                </div>
              }>
                <Show when={!monacoFailed()} fallback={renderEditFailureFallback()}>
                  {renderMonacoEditor()}
                </Show>
              </Suspense>
            </ErrorBoundary>
          }
        >
          {renderMarkdownPreview()}
        </Show>
      </div>
    </div>
  );
}
