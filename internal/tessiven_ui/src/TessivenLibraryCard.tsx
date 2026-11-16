import { For, Show, Suspense, createResource, createUniqueId, onCleanup, type JSX } from 'solid-js';
import { Tag } from '@floegence/floe-webapp-core/ui';
import { ArrowRight, Pin } from '@floegence/floe-webapp-core/icons';
import {
  createGraphLayoutEngine,
  type GraphLayoutEngine,
} from '@floegence/floe-webapp-core/graph';
import { TessivenIcon } from './TessivenIcon';
import { toRenderModel } from './presentation';
import { TessivenThumbnail } from './TessivenThumbnail';
import type { Canvas, TessivenText, TessivenTransport, Version } from './types';

export function TessivenLibraryCard(props: {
  canvas: Canvas;
  transport: TessivenTransport;
  t: TessivenText;
  locale?: string;
  layoutEngine?: GraphLayoutEngine;
  onOpen: () => void;
  actions?: JSX.Element;
}) {
  const descriptionID = createUniqueId();
  const layoutEngine = props.layoutEngine ?? createGraphLayoutEngine();
  if (!props.layoutEngine) onCleanup(() => layoutEngine.dispose());
  const [preview] = createResource(
    () => `${props.canvas.id}/versions/${props.canvas.latest_version}`,
    async (path) => {
      try {
        return await props.transport.request<Version>(
          'GET',
          `/canvases/${path}`,
        );
      } catch {
        return undefined;
      }
    },
  );
  const hasObjects = () =>
    ['nodes', 'services', 'resources'].some(
      (kind) =>
        (preview()?.document[kind as 'nodes' | 'services' | 'resources']?.length ??
          0) > 0,
    );
  const description = () =>
    props.canvas.description || preview()?.document.metadata.description;
  const placeholder = (loading: boolean, available = false) => (
    <div class="tessiven-preview-placeholder" classList={{ 'tessiven-preview-placeholder--loading': loading }}>
      <TessivenIcon kind="tessiven" />
      <span>{props.t(loading ? 'previewLoading' : available ? 'previewEmpty' : 'previewUnavailable')}</span>
    </div>
  );
  return (
    <article class="tessiven-library-card" data-tessiven-canvas={props.canvas.id}>
      <button
        type="button"
        onClick={props.onOpen}
        aria-label={props.canvas.title}
        aria-describedby={descriptionID}
      >
        {/* Preview I/O and layout must not suspend the surrounding page. */}
        <div class="tessiven-card-preview" aria-hidden="true">
          <Suspense fallback={placeholder(true)}>
            <Show
              when={preview() && hasObjects()}
              fallback={placeholder(preview.loading, !!preview())}
            >
              <TessivenThumbnail model={toRenderModel(preview()!.document)} t={props.t} engine={layoutEngine} />
            </Show>
          </Suspense>
        </div>
        <Suspense>
          <Show when={preview()?.source === 'example'}>
            <span class="tessiven-preview-badge">{props.t('example')}</span>
          </Show>
        </Suspense>
        <Show when={props.canvas.organization?.pinned}>
          <span class="tessiven-card-pin" title={props.t('pinned')} aria-label={props.t('pinned')}><Pin /></span>
        </Show>
        <div class="tessiven-card-information">
          <div class="tessiven-card-title">
            <h3 title={props.canvas.title}>{props.canvas.title}</h3>
            <ArrowRight aria-hidden="true" />
          </div>
          <div class="tessiven-library-tags tessiven-card-tags"><For each={props.canvas.organization?.tags.slice(0, 3)}>{tag => <Tag size="sm" class="tessiven-library-tag" title={tag}>{tag}</Tag>}</For>
              <Show when={(props.canvas.organization?.tags.length ?? 0) > 3}><span title={props.canvas.organization?.tags.slice(3).join(', ')}>+{props.canvas.organization!.tags.length - 3}</span></Show>
          </div>
          <div class="tessiven-card-meta">
            <span>
              {props.t('version', { version: props.canvas.latest_version })}
            </span>
            <time dateTime={new Date(props.canvas.updated_at).toISOString()}>
              {new Date(props.canvas.updated_at).toLocaleDateString(
                props.locale,
                { month: 'short', day: 'numeric' },
              )}
            </time>
          </div>
          <div class="tessiven-card-reveal" id={descriptionID}>
            <div>
              <Suspense fallback={<Show when={props.canvas.description}><p>{props.canvas.description}</p></Show>}>
                <Show when={description()}>
                  <p>{description()}</p>
                </Show>
                <Show when={preview()}>
                  <dl class="tessiven-card-counts">
                    <For each={['nodes', 'services', 'relations'] as const}>
                      {(kind) => (
                        <div>
                          <dt>{props.t(`collection.${kind}`)}</dt>
                          <dd>{preview()?.document[kind]?.length ?? 0}</dd>
                        </div>
                      )}
                    </For>
                  </dl>
                </Show>
              </Suspense>
            </div>
          </div>
        </div>
      </button>
      <Show when={props.actions}><div class="tessiven-card-actions">{props.actions}</div></Show>
    </article>
  );
}
