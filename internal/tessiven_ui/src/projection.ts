import type {
  GraphInput,
  GraphNode,
  GraphEdge,
  GraphLayoutOptions,
  GraphRoutingOptions,
} from '@floegence/floe-webapp-core/graph';
import { createRelationIndex, summarizeRelations, relationSectionHeight, type RelationDetail, type RelationSummary } from './relations';
import type {
  RenderModel,
  GenericObject,
  CanvasNode,
  Group,
  Instance,
  Relation,
  Resource,
  BusinessService,
} from './types';

export type Card =
  | {
      kind: 'group';
      group: Group;
      nodes: CanvasNode[];
      expanded: boolean;
      aggregated: boolean;
      selectedNode?: string;
      instances: Instance[];
    }
  | { kind: 'node'; node: CanvasNode; instances: Instance[]; group?: Group; groupInstances: Instance[] }
  | { kind: 'resource'; resource: Resource }
  | { kind: 'service'; service: BusinessService; instanceCount: number }
  | { kind: 'object'; object: GenericObject };
export type Projection = {
  graph: GraphInput;
  cards: Map<string, Card>;
  relations: Map<string, Relation[]>;
  internalRelations: Map<string, InternalRelation[]>;
  groupRelations: Map<string, RelationSummary[]>;
  relationDetails: Map<string, RelationDetail>;
  nodeRelations: Map<string, RelationDetail[]>;
  serviceTargets: ReadonlyMap<string, ReadonlySet<string>>;
  appearances: Map<string, string[]>;
  memberships: Map<string, Group[]>;
  instanceMemberships: Map<string, Group[]>;
};
export type InternalRelation = {
  relation: Relation;
  fromLabel: string;
  toLabel: string;
  fromServiceRef?: string;
  toServiceRef?: string;
};

export type NodeServiceScope = 'all' | 'group';
export const collapsedServiceLimit = 4;

// Rendering identities are derived from stable business object IDs. Grouping never changes
// the stored graph or turns a group into a service-operation target.
export function projectCanvas(
  document: RenderModel,
  expanded: ReadonlySet<string>,
  selectedNodes: Readonly<Record<string, string>>,
  serviceScope: NodeServiceScope = 'all',
): Projection {
  const nodes: GraphNode[] = [],
    cards = new Map<string, Card>(),
    relationGroups = new Map<string, Relation[]>();
  const memberships = new Map<string, Group[]>(),
    appearances = new Map<string, string[]>(),
    instanceGroups = new Map<string, Group[]>();
  const hosts = new Map((document.nodes ?? []).map((node) => [node.id, node]));
  const instances = document.instances ?? [];
  const byNode = new Map<string, Instance[]>();
  const byID = new Map(instances.map((instance) => [instance.id, instance]));
  const byService = new Map<string, Instance[]>();
  for (const instance of instances) {
    const list = byNode.get(instance.nodeRef) ?? [];
    list.push(instance);
    byNode.set(instance.nodeRef, list);
    const serviceInstances = byService.get(instance.serviceRef) ?? [];
    serviceInstances.push(instance);
    byService.set(instance.serviceRef, serviceInstances);
  }
  const groups = document.groups ?? [];
  const groupInstances = new Map<string, Instance[]>();
  const instancesByGroupHost = new Map<string, Map<string, Instance[]>>();
  for (const group of groups) {
    for (const id of group.nodeRefs) {
      const member = memberships.get(id) ?? [];
      member.push(group);
      memberships.set(id, member);
    }
    const members = group.instanceRefs
      ? group.instanceRefs.flatMap(id => byID.has(id) ? [byID.get(id)!] : [])
      : group.nodeRefs.flatMap(id => byNode.get(id) ?? []);
    groupInstances.set(group.id, members);
    const groupedHosts = new Map<string, Instance[]>();
    for (const instance of members) {
      const hosted = groupedHosts.get(instance.nodeRef) ?? [];
      hosted.push(instance);
      groupedHosts.set(instance.nodeRef, hosted);
    }
    instancesByGroupHost.set(group.id, groupedHosts);
    for (const instance of members) {
      const member = instanceGroups.get(instance.id) ?? [];
      member.push(group);
      instanceGroups.set(instance.id, member);
    }
  }
  // DSL identities remain canonical. Only repeated host views need a distinct
  // renderer ID; its separator cannot collide with a schema-valid object ID.
  const viewID = (id: string, group?: Group) =>
    group && (memberships.get(id)?.length ?? 0) > 1 ? `${group.id}::${id}` : id;
  const addHost = (node: CanvasNode, group?: Group) => {
    const hosted = serviceScope === 'group' && group
      ? instancesByGroupHost.get(group.id)?.get(node.id) ?? []
      : byNode.get(node.id) ?? [];
    const serviceCount = new Set(hosted.map((instance) => instance.serviceRef))
      .size;
    nodes.push({
      id: viewID(node.id, group),
      label: node.name,
      parentId: group?.id,
      width: 280,
      height: 128 + serviceCount * 49,
    });
    const id = viewID(node.id, group);
    cards.set(id, { kind: 'node', node, instances: hosted, group, groupInstances: group ? groupInstances.get(group.id)! : [] });
    const views = appearances.get(node.id) ?? [];
    views.push(id);
    appearances.set(node.id, views);
  };
  for (const group of document.groups ?? []) {
    const members = group.nodeRefs.flatMap((id) =>
      hosts.has(id) ? [hosts.get(id)!] : [],
    );
    const open = expanded.has(group.id),
      aggregated = members.length > 15;
    const selectedNode = members.some(
      (node) => node.id === selectedNodes[group.id],
    )
      ? selectedNodes[group.id]
      : members[0]?.id;
    const selectedMembers = aggregated
      ? members.filter((node) => node.id === selectedNode)
      : members;
    const groupedInstances = groupInstances.get(group.id)!;
    const serviceIDs = new Set(
      groupedInstances.map((instance) => instance.serviceRef),
    );
    nodes.push({
      id: group.id,
      label: group.name,
      kind: open && members.length ? 'group' : 'node',
      width: 320,
      height: open ? 108 : 116 + Math.min(serviceIDs.size, collapsedServiceLimit) * 36 + (serviceIDs.size > collapsedServiceLimit ? 26 : 0),
    });
    cards.set(group.id, {
      kind: 'group',
      group,
      nodes: members,
      expanded: open,
      aggregated,
      selectedNode,
      instances: groupedInstances,
    });
    if (open) for (const node of selectedMembers) addHost(node, group);
  }
  for (const node of hosts.values())
    if (!memberships.has(node.id)) addHost(node);
  for (const resource of document.resources ?? []) {
    nodes.push({
      id: resource.id,
      label: resource.name,
      width: 220,
      height: resource.endpoint ? 158 : 110,
    });
    cards.set(resource.id, { kind: 'resource', resource });
  }
  for (const object of document.objects ?? []) {
    nodes.push({ id: object.id, label: object.name, width: 240,
      height: 116 + (object.description ? 36 : 0) + Math.min(object.facts?.length ?? 0, 3) * 24 });
    cards.set(object.id, { kind: 'object', object });
  }
  const serviceTargets = new Map<string, Set<string>>();
  const serviceCounts = new Map<string, number>();
  const instanceTargets = (instance: Instance, detailed: boolean): string[] => {
    const owners = instanceGroups.get(instance.id) ?? [];
    if (owners.length) return owners.map(group => {
      const id = viewID(instance.nodeRef, group);
      return detailed && cards.has(id) ? id : group.id;
    });
    const owner = memberships.get(instance.nodeRef)?.[0];
    const view = appearances.get(instance.nodeRef)?.[0];
    return [detailed && view ? view : owner?.id ?? instance.nodeRef];
  };
  for (const instance of instances) {
    serviceCounts.set(
      instance.serviceRef,
      (serviceCounts.get(instance.serviceRef) ?? 0) + 1,
    );
    if (!serviceTargets.has(instance.serviceRef))
      serviceTargets.set(instance.serviceRef, new Set());
    for (const target of instanceTargets(instance, false)) serviceTargets.get(instance.serviceRef)!.add(target);
  }
  for (const service of document.services ?? [])
    if (
      !serviceTargets.has(service.id) ||
      serviceTargets.get(service.id)!.size > 15
    ) {
      // A widely distributed logical service is one relationship endpoint.
      // Its host rows stay visible; expanding every host-to-host pair would
      // invent instance-level observations and produce quadratic edge counts.
      nodes.push({
        id: service.id,
        label: service.name,
        width: 240,
        height: 90,
      });
      cards.set(service.id, {
        kind: 'service',
        service,
        instanceCount: serviceCounts.get(service.id) ?? 0,
      });
      serviceTargets.set(service.id, new Set([service.id]));
    }
  const hostTargets = (nodeId: string): string[] => {
    const owners = memberships.get(nodeId);
    if (owners?.length) return [...new Set(owners.map(group => {
      const view = viewID(nodeId, group);
      return cards.has(view) ? view : group.id;
    }))];
    return [appearances.get(nodeId)?.[0] ?? nodeId];
  };
  type Endpoint = { id: string; hostId?: string };
  const endpoints = (id: string): Endpoint[] => {
    if (serviceTargets.has(id)) return [...serviceTargets.get(id)!].map(target => ({ id: target }));
    const instance = byID.get(id);
    if (instance) return [...new Set(instanceTargets(instance, true))].map(target => ({ id: target, hostId: instance.nodeRef }));
    if (hosts.has(id)) return hostTargets(id).map(target => ({ id: target, hostId: id }));
    return [{ id }];
  };
  const edges: GraphEdge[] = [];
  const internalRelations = new Map<string, InternalRelation[]>();
  const relationIndex = createRelationIndex(document);
  const internalIDs = new Map<string, Set<string>>();
  const poolIDs = new Map<string, Set<string>>();
  const visibleServices = new Map([...cards].flatMap(([id, card]) =>
    card.kind === 'node' || card.kind === 'group'
      ? [[id, new Set(card.instances.map(instance => instance.serviceRef))] as const] : []));
  const addPoolRelation = (groupId: string, detail: RelationDetail) => {
    if (serviceScope === 'group' && [detail.from, detail.to].some(endpoint =>
      endpoint.serviceRef && !visibleServices.get(groupId)?.has(endpoint.serviceRef))) return;
    const refs = poolIDs.get(groupId) ?? new Set<string>();
    refs.add(detail.relation.id);
    poolIDs.set(groupId, refs);
  };
  const addInternalRelation = (target: string, relation: Relation) => {
    const detail = relationIndex.details.get(relation.id)!;
    const card = cards.get(target);
    if (card?.kind === 'group') { addPoolRelation(target, detail); return; }
    if (serviceScope === 'group' && card?.kind === 'node' && card.group
      && [detail.from, detail.to].some(endpoint => endpoint.serviceRef && !visibleServices.get(target)?.has(endpoint.serviceRef))) return;
    const seen = internalIDs.get(target) ?? new Set<string>();
    if (seen.has(relation.id)) return;
    seen.add(relation.id);
    internalIDs.set(target, seen);
    const values = internalRelations.get(target) ?? [];
    values.push({ relation, fromLabel: detail.from.label, toLabel: detail.to.label,
      fromServiceRef: detail.from.serviceRef, toServiceRef: detail.to.serviceRef });
    internalRelations.set(target, values);
  };
  const endpointGroups = new Map<string, Set<string>>();
  const ownerGroups = (id: string): ReadonlySet<string> => {
    let result = endpointGroups.get(id);
    if (!result) {
      const instance = byID.get(id);
      const members = instance ? [instance] : byService.get(id) ?? [];
      result = new Set(members.length
        ? members.flatMap(member => (instanceGroups.get(member.id) ?? memberships.get(member.nodeRef) ?? []).map(group => group.id))
        : (memberships.get(id) ?? []).map(group => group.id));
      if (cards.get(id)?.kind === 'group') result.add(id);
      endpointGroups.set(id, result);
    }
    return result;
  };
  for (const relation of document.relations ?? []) {
    // Service-level relations are intentionally kept at the logical group
    // level for routing. When both endpoints have instances on one host, add
    // the same relation to that host card so a group self-loop is unnecessary.
    const detail = relationIndex.details.get(relation.id)!;
    const sharedHosts = relationIndex.sharedHosts(detail);
    const targetGroups = ownerGroups(relation.to);
    for (const groupId of ownerGroups(relation.from))
      if (targetGroups.has(groupId)) addPoolRelation(groupId, detail);
    for (const nodeId of sharedHosts)
      for (const group of memberships.get(nodeId) ?? []) addPoolRelation(group.id, detail);
    const localOwners = new Set<string>();
    for (const nodeId of sharedHosts)
      for (const owner of hostTargets(nodeId)) {
        localOwners.add(owner);
        const card = cards.get(owner);
        if (card?.kind === 'node' && card.group) localOwners.add(card.group.id);
        addInternalRelation(owner, relation);
      }
    for (const source of endpoints(relation.from))
      for (const target of endpoints(relation.to)) {
        if (source.hostId && source.hostId === target.hostId) {
          for (const owner of hostTargets(source.hostId)) addInternalRelation(owner, relation);
          continue;
        }
        const card = cards.get(source.id);
        if (source.id === target.id && (card?.kind === 'node' || card?.kind === 'group')) {
          // A relationship inside one visible card is a compact, inspectable
          // row. Expanded hosts already show co-located calls, so the group
          // header does not repeat the same row.
          if (!localOwners.has(source.id)) addInternalRelation(source.id, relation);
          continue;
        }
        const key = `${source.id}/${target.id}`;
        if (!relationGroups.has(key)) {
          relationGroups.set(key, []);
          edges.push({ id: key, source: source.id, target: target.id, label: relation.kind });
        }
        relationGroups.get(key)!.push(relation);
      }
  }
  const groupRelations = new Map(groups.map(group => [group.id, summarizeRelations(
    [...(poolIDs.get(group.id) ?? [])].map(id => relationIndex.details.get(id)!), new Set(group.nodeRefs),
  )]));
  const nodeRelations = new Map<string, RelationDetail[]>();
  for (const detail of relationIndex.details.values())
    for (const nodeId of detail.nodeRefs) {
      const values = nodeRelations.get(nodeId) ?? [];
      values.push(detail);
      nodeRelations.set(nodeId, values);
    }
  for (const node of nodes) {
    const card = cards.get(node.id);
    if (card?.kind !== 'group') node.height += relationSectionHeight(internalRelations.get(node.id)?.length ?? 0);
  }
  for (const edge of edges) {
    const values = relationGroups.get(edge.id)!;
    edge.label =
      values.length > 1
        ? String(values.length)
        : (values[0]?.protocol ?? values[0]?.kind);
  }
  const order = new Map(
    (document.presentation?.order ?? []).map((id, index) => [id, index]),
  );
  if (order.size)
    nodes.sort(
      (a, b) => {
        const rank = (id: string) => {
          const card = cards.get(id);
          return order.get(card?.kind === 'node' ? card.node.id : id) ?? Infinity;
        };
        return rank(a.id) - rank(b.id);
      },
    );
  return { graph: { nodes, edges }, cards, relations: relationGroups, internalRelations, groupRelations, relationDetails: relationIndex.details, nodeRelations, serviceTargets, appearances, memberships, instanceMemberships: instanceGroups };
}

export function projectPositions(document: RenderModel, projection: Projection) {
  const visible = new Set(projection.graph.nodes.map(node => node.id));
  return (document.presentation?.positions ?? []).flatMap(position => {
    const nodeId = projection.appearances.get(position.objectRef)?.[0] ?? position.objectRef;
    return visible.has(nodeId) ? [{ nodeId, x: position.x, y: position.y }] : [];
  });
}

export function projectLayoutLayers(
  document: RenderModel,
  projection: Projection,
): string[][] | undefined {
  const authored = document.presentation?.layers;
  if (!authored) return undefined;
  const visible = new Set(projection.graph.nodes.map(node => node.id));
  return authored.map(layer => layer.flatMap(id => visible.has(id) ? [id] : []))
    .filter(layer => layer.length > 0);
}

/** Keep arrow approaches clear of rounded cards; shared with previews and focused routes. */
export const canvasRoutingOptions: GraphRoutingOptions = { edgeClearance: 24, edgeAnchorInset: 24 };

/** Declared responsibilities only; physical host identity is never inferred from names. */
export function hostedKinds(instances: readonly Instance[], services: ReadonlyMap<string, BusinessService>): string[] {
  return [...new Set(instances.flatMap(instance => {
    const service = services.get(instance.serviceRef);
    return service ? [service.kind] : [];
  }))];
}

export function authoredLayer(document: RenderModel, id: string): number | undefined {
  const index = document.presentation?.layers?.findIndex(layer => layer.includes(id));
  return index !== undefined && index >= 0 ? index + 1 : undefined;
}

/** Product geometry budgets shared by the full canvas and its preview. */
export function projectLayoutOptions(
  document: RenderModel,
  projection: Projection,
  positionMode?: GraphLayoutOptions['positionMode'],
): GraphLayoutOptions {
  const visibleGroups = new Set(projection.graph.nodes.filter(node => node.kind === 'group').map(node => node.id));
  const hasNodeSelector = [...projection.cards.values()].some(card => card.kind === 'group' && card.expanded && card.aggregated);
  const groups = [...projection.cards.values()].filter(card => card.kind === 'group');
  const collapsedOverview = groups.length > 0 && groups.every(card => !card.expanded);
  return {
    groupLayouts: Object.fromEntries(Object.entries(document.presentation?.groupLayouts ?? {})
      .filter(([id]) => visibleGroups.has(id))),
    direction: document.presentation?.direction ?? 'RIGHT',
    layers: projectLayoutLayers(document, projection),
    aspectRatio: 1.6,
    ...canvasRoutingOptions,
    spacing: 64,
    groupPadding: { top: hasNodeSelector ? 160 : 112, right: 32, bottom: 32, left: 32 },
    positions: projectPositions(document, projection),
    positionMode: positionMode ?? (collapsedOverview ? 'compact' : 'preferred'),
  };
}

export type Difference = {
  id: string;
  kind: string;
  change: 'added' | 'removed' | 'changed';
};
export function compareDocuments(
  before: RenderModel,
  after: RenderModel,
): Difference[] {
  const output: Difference[] = [];
  for (const kind of [
    'nodes',
    'groups',
    'services',
    'instances',
    'resources',
    'relations',
    'evidence',
    'objects',
  ] as const) {
    const old = new Map((before[kind] ?? []).map((value) => [value.id, value]));
    const next = new Map((after[kind] ?? []).map((value) => [value.id, value]));
    for (const [id, value] of next) {
      if (!old.has(id)) output.push({ id, kind, change: 'added' });
      else if (JSON.stringify(old.get(id)) !== JSON.stringify(value))
        output.push({ id, kind, change: 'changed' });
    }
    for (const id of old.keys())
      if (!next.has(id)) output.push({ id, kind, change: 'removed' });
  }
  for (const kind of ['metadata', 'presentation'] as const)
    if (JSON.stringify(before[kind]) !== JSON.stringify(after[kind]))
      output.push({ id: kind, kind, change: 'changed' });
  return output;
}
