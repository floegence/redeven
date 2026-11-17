import { For, Show, createMemo, createResource, createUniqueId } from 'solid-js';
import {
  graphSectionPath,
  type GraphLayoutEngine,
  type GraphLayoutNode,
} from '@floegence/floe-webapp-core/graph';
import { projectCanvas, projectLayoutOptions, canvasRoutingOptions, authoredLayer, hostedKinds } from './projection';
import { projectOverviewConnections } from './connections';
import { Layers } from '@floegence/floe-webapp-core/icons';
import { TessivenIcon } from './TessivenIcon';
import type { RenderModel, TessivenText } from './types';

export function TessivenThumbnail(props: {
  model: RenderModel;
  t: TessivenText;
  engine: GraphLayoutEngine;
}) {
  const arrowID = createUniqueId();
  const projection = createMemo(() =>
    projectCanvas(
      props.model,
      new Set(props.model.presentation?.initiallyExpanded ?? []),
      {},
    ),
  );
  const [layout] = createResource(projection, async (projected) => {
    try {
      const geometry = await props.engine.layout(projected.graph, { ...projectLayoutOptions(props.model, projected), routing: 'none' });
      const edges = await props.engine.route(geometry, projectOverviewConnections(projected).edges, canvasRoutingOptions);
      return { ...geometry, edges };
    } catch {
      return undefined;
    }
  });
  const services = createMemo(
    () => new Map((props.model.services ?? []).map(service => [service.id, service])),
  );
  const renderObject = (node: GraphLayoutNode) => {
    const card = projection().cards.get(node.id)!;
    if (card.kind === 'node' || card.kind === 'group') {
      const hosted = [...new Set(card.instances.map(instance => instance.serviceRef))]
        .flatMap(id => services().has(id) ? [services().get(id)!] : []);
      const kinds = hostedKinds(card.instances, services());
      const layer = authoredLayer(props.model, node.id);
      return (
        <div
          class="tessiven-thumbnail-host"
          classList={{ 'tessiven-thumbnail-group': card.kind === 'group' }}
          data-expanded={card.kind === 'group' ? card.expanded : undefined}
          data-tone={((layer ?? 1) - 1) % 4}
        >
          <div class="tessiven-thumbnail-header">
            <Show when={card.kind === 'group'} fallback={<TessivenIcon kind="node" />}>
              <span class="tessiven-group-mark"><Show when={layer} fallback={<Layers />}>{String(layer).padStart(2, '0')}</Show></span>
            </Show>
            <strong>{node.label}</strong>
          </div>
          <Show when={card.kind === 'group'}>
            <small>{props.t('logicalGroup')} · {props.t('nodeCount', { count: card.kind === 'group' ? card.nodes.length : 0 })}</small>
          </Show>
          <Show when={card.kind === 'node'}><small>{kinds.map(kind => props.t(`kind.${kind}`)).join(' · ')}</small></Show>
          <Show when={card.kind !== 'group' || !card.expanded}>
            <For each={hosted.slice(0, 4)}>
              {(service) => (
                <div class="tessiven-thumbnail-service">
                  <TessivenIcon kind={service.kind} name={service.name} />
                  <span>{service.name}</span>
                </div>
              )}
            </For>
            <Show when={hosted.length > 4}>
              <small>{props.t('moreServices', { count: hosted.length - 4 })}</small>
            </Show>
          </Show>
        </div>
      );
    }
    if (card.kind === 'object') return (
      <div class="tessiven-thumbnail-resource" data-kind="storage"><TessivenIcon kind="tessiven" /><strong>{card.object.name}</strong><small>{card.object.kind}</small></div>
    );
    const kind = card.kind === 'resource' ? card.resource.kind : card.service.kind;
    return (
      <div
        class="tessiven-thumbnail-resource"
        data-compact={card.kind === 'resource' && !card.resource.endpoint}
        data-kind={['domain', 'cdn', 'gateway', 'load_balancer'].includes(kind) ? 'network' : 'storage'}
      >
        <TessivenIcon kind={kind} name={card.kind === 'service' ? card.service.name : undefined} />
        <strong>{node.label}</strong>
        <small>{card.kind === 'resource'
          ? props.t(`kind.${kind}`)
          : card.instanceCount
            ? `${props.t('collection.instances')} · ${card.instanceCount}`
            : props.t('unplacedService')}</small>
      </div>
    );
  };
  return (
    <Show
      when={layout()}
      fallback={
        <div class="tessiven-preview-placeholder">
          <TessivenIcon kind="tessiven" />
          <span>{props.t(layout.loading ? 'previewLoading' : 'previewUnavailable')}</span>
        </div>
      }
    >
      {(value) => {
        const bounds = () => value().bounds;
        return (
          <svg
            class="tessiven-thumbnail"
            viewBox={`${bounds().x - 32} ${bounds().y - 32} ${bounds().width + 64} ${bounds().height + 64}`}
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            <defs>
              <marker
                id={arrowID}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M0 1L9 5L0 9" fill="none" stroke="currentColor" stroke-width="1.5" />
              </marker>
            </defs>
            <For each={value().edges}>
              {(edge) => (
                <g data-preview-edge={edge.id}>
                  <For each={edge.sections}>
                    {(section) => (
                      <path
                        class="tessiven-thumbnail-edge"
                        d={graphSectionPath(section)}
                        marker-end={`url(#${arrowID})`}
                      />
                    )}
                  </For>
                </g>
              )}
            </For>
            <For each={value().nodes}>
              {(node) => (
                <foreignObject
                  data-preview-object={node.id}
                  x={node.x}
                  y={node.y}
                  width={node.width}
                  height={node.height}
                >
                  {renderObject(node)}
                </foreignObject>
              )}
            </For>
          </svg>
        );
      }}
    </Show>
  );
}
