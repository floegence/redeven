import { readSessionEvents } from '../services/sessionHTTP';
import {
  PluginPlatformRequestError,
  pluginPlatformErrorCodes,
  type PluginInspectedInstallOperation,
  type PluginPlatformClient,
  type PluginRequestOptions,
  type PluginRetainedRecoveryInspection,
  type PluginRetainedRecoveryInspectOptions,
} from '@floegence/redevplugin-ui';

import { officialPluginCatalog } from './officialPluginCatalog';
import { fetchLocalApiJSON, fetchLocalApiJSONResponse, prepareLocalApiRequestInit } from '../services/localApi';
import { projectPluginInventory } from './pluginInventoryProjection';
import { projectPluginProcessStatus } from './pluginProcessStatus';
import type {
  OfficialPluginCatalogItem,
  ExternalPluginCommitResult,
  ExternalPluginInspection,
  ExternalPluginInspectionRequest,
  PluginInventoryProjection,
  PluginManagementCommand,
  ReDevPluginRecord,
  PluginMarketRefreshEvent,
  PluginMarketSnapshot,
  PluginMarketDetail,
  PluginProcessStatus,
  PluginDownloadProgress,
} from './pluginTypes';

const INVENTORY_MARKET_TIMEOUT_MS = 5_000;
const MARKET_REFRESH_TIMEOUT_MS = 20_000;

export type PluginMarketCatalogResult = Readonly<{
  generation: number;
  changed: boolean;
  stale: boolean;
}>;

export type PluginLifecycleAPI = ReturnType<typeof createPluginLifecycleAPI>;

export class ExternalPackageInspectionTerminalError extends PluginPlatformRequestError {
  constructor(message: string) { super('PLUGIN_INVALID_REQUEST', message, {}, 'not_committed'); }
}

export function createPluginLifecycleAPI(
  client: PluginPlatformClient,
  catalogSeed?: readonly OfficialPluginCatalogItem[],
  loadMarket: (signal?: AbortSignal) => Promise<PluginMarketSnapshot> = loadPluginMarketSnapshot,
  refreshMarket: (signal?: AbortSignal) => Promise<PluginMarketSnapshot> = refreshPluginMarketSnapshot,
) {
  let catalog: readonly OfficialPluginCatalogItem[] = catalogSeed ?? [];
  let marketUnavailable = false;
  let marketGeneration: number | undefined;
  let adoptionEvidence = '';
  const listInstalledPlugins = async (options: PluginRequestOptions = {}): Promise<ReDevPluginRecord[]> => {
    const result = await client.catalog(options);
    return result.plugins;
  };

  const acceptMarketSnapshot = (snapshot: PluginMarketSnapshot, requireFresh: boolean): PluginMarketCatalogResult => {
    const nextCatalog = officialPluginCatalog(snapshot);
    if (marketGeneration !== undefined && snapshot.generation < marketGeneration) {
      return { generation: marketGeneration, changed: false, stale: marketUnavailable };
    }
    // Statistics are passive evidence and intentionally do not change the
    // immutable package catalog generation. Compare their closed fields too.
    const nextAdoptionEvidence = JSON.stringify(snapshot.plugins.map(plugin => [
      plugin.plugin_id, plugin.adoption?.total, plugin.adoption?.recent,
      plugin.adoption?.started_at, plugin.adoption?.sampled_at,
    ]));
    const changed = marketGeneration !== snapshot.generation || adoptionEvidence !== nextAdoptionEvidence;
    adoptionEvidence = nextAdoptionEvidence;
    catalog = nextCatalog;
    marketGeneration = snapshot.generation;
    marketUnavailable = false;
    if (snapshot.stale || snapshot.source === 'cache') {
      marketUnavailable = catalog.length === 0;
      if (requireFresh) throw new Error('The plugin market is using stale cached data');
    }
    return {
      generation: snapshot.generation,
      changed,
      stale: snapshot.stale || snapshot.source === 'cache',
    };
  };

  const loadCachedMarketCatalog = async (options: PluginRequestOptions = {}): Promise<PluginMarketCatalogResult> => {
    if (catalogSeed !== undefined) {
      catalog = catalogSeed;
      marketUnavailable = false;
      return { generation: marketGeneration ?? 0, changed: false, stale: false };
    }
    try {
      const snapshot = await withAbortTimeout(
        (signal) => loadMarket(signal),
        options.signal,
        INVENTORY_MARKET_TIMEOUT_MS,
        'Loading the plugin market',
      );
      return acceptMarketSnapshot(snapshot, false);
    } catch (error) {
      marketUnavailable = catalog.length === 0;
      throw error;
    }
  };

  const refreshMarketCatalog = async (options: PluginRequestOptions = {}): Promise<PluginMarketCatalogResult> => {
    if (catalogSeed !== undefined) {
      catalog = catalogSeed;
      marketUnavailable = false;
      return { generation: marketGeneration ?? 0, changed: false, stale: false };
    }
    try {
      const snapshot = await withAbortTimeout(
        (signal) => refreshMarket(signal),
        options.signal,
        MARKET_REFRESH_TIMEOUT_MS,
        'Refreshing the plugin market',
      );
      return acceptMarketSnapshot(snapshot, true);
    } catch (error) {
      marketUnavailable = catalog.length === 0;
      throw error;
    }
  };

  const loadInventoryProjection = async (options: PluginRequestOptions = {}): Promise<PluginInventoryProjection> => {
    const installedPluginsPromise = listInstalledPlugins(options);
    const installedPlugins = await installedPluginsPromise;
    if (catalogSeed !== undefined) {
      catalog = catalogSeed;
    }
    const [permissionsResult, securityPoliciesResult, permissionRequirementResults] = installedPlugins.length > 0
      ? await Promise.all([
      withAbortTimeout(
        (signal) => client.listPermissions({ active_only: true }, { ...options, signal }),
        options.signal,
        INVENTORY_MARKET_TIMEOUT_MS,
        'Loading plugin permissions',
      ).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason) => ({ status: 'rejected' as const, reason }),
      ),
      withAbortTimeout(
        (signal) => client.listSecurityPolicies({ ...options, signal }),
        options.signal,
        INVENTORY_MARKET_TIMEOUT_MS,
        'Loading plugin security policies',
      ).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason) => ({ status: 'rejected' as const, reason }),
      ),
      Promise.all(installedPlugins.map((plugin) => withAbortTimeout(
        (signal) => client.getPermissionRequirements({
          plugin_instance_id: plugin.plugin_instance_id,
        }, { ...options, signal }),
        options.signal,
        INVENTORY_MARKET_TIMEOUT_MS,
        `Loading permissions for ${plugin.plugin_instance_id}`,
      ).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason) => ({ status: 'rejected' as const, reason }),
      ))),
    ])
      : [
          { status: 'fulfilled' as const, value: { permissions: [] } },
          { status: 'fulfilled' as const, value: { security_policies: [] } },
          [],
        ] as const;
    const permissionRequirements = permissionRequirementResults.flatMap((result) => (
      result.status === 'fulfilled' ? [result.value] : []
    ));
    const supplementalUnavailable = permissionsResult.status === 'rejected'
      || securityPoliciesResult.status === 'rejected';
    const unavailablePluginIDs = new Set(permissionRequirementResults.flatMap((result, index) => (
      result.status === 'rejected' ? [installedPlugins[index]?.plugin_instance_id] : []
    )).filter((value): value is string => Boolean(value)));
    const processStatusByInstanceID = new Map<string, PluginProcessStatus | undefined>();
    if (typeof client.listDiagnosticEvents === 'function') {
      await Promise.all(installedPlugins.map(async (plugin) => {
        try {
          const result = await withAbortTimeout(
            (signal) => client.listDiagnosticEvents({
              plugin_instance_id: plugin.plugin_instance_id,
              limit: 100,
            }, { ...options, signal }),
            options.signal,
            INVENTORY_MARKET_TIMEOUT_MS,
            `Loading diagnostics for ${plugin.plugin_instance_id}`,
          );
          processStatusByInstanceID.set(plugin.plugin_instance_id, projectPluginProcessStatus(result.diagnostic_events));
        } catch {
          processStatusByInstanceID.set(plugin.plugin_instance_id, undefined);
        }
      }));
    }
    const projection = projectPluginInventory({
      officialCatalog: catalog,
      installedPlugins,
      permissionGrants: permissionsResult.status === 'fulfilled' ? permissionsResult.value.permissions : [],
      permissionRequirements,
      securityPolicies: securityPoliciesResult.status === 'fulfilled' ? securityPoliciesResult.value.security_policies : [],
      processStatusByInstanceID,
    });
    return {
      ...projection,
      items: projection.items.map((item) => (
        item.pluginInstanceID && (supplementalUnavailable || unavailablePluginIDs.has(item.pluginInstanceID))
          ? { ...item, lifecycleState: 'needs_attention' as const, attentionReason: 'diagnostic_error' as const }
          : item
      )),
      marketUnavailable,
    };
  };

  const inspectExternalPackage = async (
    request: ExternalPluginInspectionRequest,
    options: PluginRequestOptions = {},
    report?: (progress: PluginDownloadProgress) => void,
  ): Promise<ExternalPluginInspection> => {
    if (request.sourceKind === 'package_upload') {
      return client.inspectUploadedExternalPackage(request.intent, request.file, options);
    }
    const transfer = report ? crypto.randomUUID() : undefined;
    const query = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observe = async () => {
      if (!transfer || !report || query.signal.aborted) return;
      try {
        const status = await client.getPackageTransferProgress({ transfer_id: transfer }, { signal: query.signal });
        if (!query.signal.aborted && status.stage !== 'inactive') report({ stage: status.stage, received: status.received_bytes, total: status.total_bytes });
      } catch { /* A lost progress sample does not decide the download outcome. */ }
      if (!query.signal.aborted) timer = setTimeout(() => void observe(), 400);
    };
    const download = () => request.sourceKind === 'installed_source' ? client.inspectPluginUpdate({
      plugin_instance_id: request.pluginInstanceID,
      expected_management_revision: request.expectedManagementRevision,
      ...(transfer ? { transfer_id: transfer } : {}),
    }, options) : client.inspectExternalPackage({
      intent: request.intent,
      ...(transfer ? { transfer_id: transfer } : {}),
      ...(request.sourceKind === 'github_repository' && request.expected ? {
        expected_plugin_id: request.expected.release.plugin_id,
        expected_publisher_id: request.expected.release.publisher_id,
        expected_version: request.expected.release.version,
        expected_archive_sha256: request.expected.release.asset.sha256,
        expected_package_sha256: `sha256:${request.expected.release.package_sha256}`,
        expected_security_summary_sha256: request.expected.summary_sha256,
        expected_contract_set_sha256: request.expected.contract_set_sha256,
      } : {}),
      source: request.sourceKind === 'package_url'
        ? { kind: 'package_url' as const, url: request.url }
        : {
            kind: 'github_repository' as const,
            url: request.url,
            host: 'redeven',
            ...(request.tag?.trim() ? { tag: request.tag.trim() } : {}),
            ...(request.pluginID ? { plugin_id: request.pluginID } : {}),
            ...(request.repositoryID ? { repository_id: request.repositoryID } : {}),
            ...(request.releaseID ? { release_id: request.releaseID } : {}),
            ...(request.assetID ? { asset_id: request.assetID } : {}),
          },
    }, options);
    const cancel = () => { if (transfer) void client.cancelPackageTransfer({ transfer_id: transfer }).catch(() => undefined); };
    options.signal?.throwIfAborted();
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (transfer) timer = setTimeout(() => void observe(), 150);
    try {
      return await download();
    } finally {
      query.abort();
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
    }
  };

  const requestByInspection = new Map<string, { id: string; permissions: string[]; automatic: boolean }>();
  const activeInstalls = new Map<string, Promise<ExternalPluginCommitResult>>();
  const startInspectedInstall = (
    inspection: ExternalPluginInspection,
    requestID: string,
    options: PluginRequestOptions = {},
    automatic = false,
    permissions: readonly string[] = [],
  ): Promise<PluginInspectedInstallOperation> => client.startInspectedInstall({
    request_id: requestID,
    inspection_id: inspection.inspection_id,
    expected_package_sha256: inspection.inspected_hashes.package_sha256,
    ...(automatic ? { automatic: true } : {}),
    ...(permissions.length ? { approved_permissions: [...permissions] } : {}),
  }, options);

  const listInspectedInstalls = async (options: PluginRequestOptions = {}): Promise<PluginInspectedInstallOperation[]> => {
    const operations: PluginInspectedInstallOperation[] = [];
    let cursor = 0;
    do {
      const page = await client.listInspectedInstalls({ limit: 500, cursor }, options);
      operations.push(...page.operations);
      if (page.next_cursor !== 0 && page.next_cursor <= cursor) throw new Error('Invalid installation cursor');
      cursor = page.next_cursor;
    } while (cursor !== 0);
    return operations;
  };

  const getInspectedInstall = (requestID: string, options: PluginRequestOptions = {}) => client.getInspectedInstall(requestID, options);
  const listInstallExecutionEvents = (executionID: string, cursor: number, options: PluginRequestOptions = {}) => client.listExecutionEvents(executionID, { after_cursor: cursor, limit: 1_000 }, options);

  const performInspectedInstall = async (
    inspection: ExternalPluginInspection,
    options: PluginRequestOptions = {},
    automatic = false,
    permissions: readonly string[] = [],
  ): Promise<ExternalPluginCommitResult> => {
    const prior = requestByInspection.get(inspection.inspection_id);
    const existingRequest = !!prior;
    const requireCurrentInspection = () => {
      if (!(Date.parse(inspection.expires_at) > Date.now())) {
        throw new ExternalPackageInspectionTerminalError('Inspect the package again before installing');
      }
    };
    if (!existingRequest) requireCurrentInspection();
    const request = prior ?? { id: crypto.randomUUID(), permissions: [...permissions].sort(), automatic };
    const requestID = request.id;
    requestByInspection.set(inspection.inspection_id, request);
    const startOrReconcile = async (): Promise<PluginInspectedInstallOperation> => {
      try { return await startInspectedInstall(inspection, requestID, options, automatic, request.permissions); }
      catch (error) {
        if (error instanceof PluginPlatformRequestError && error.mutationOutcome === 'not_committed') {
          requestByInspection.delete(inspection.inspection_id);
          if (error.errorCode === 'PLUGIN_INVALID_REQUEST') throw new ExternalPackageInspectionTerminalError('Inspect the package again before installing');
          throw error;
        }
        return getInspectedInstall(requestID, options);
      }
    };
    let receipt: PluginInspectedInstallOperation;
    if (existingRequest) {
      // Reconcile the original operation; never invent a retry after an uncertain write.
      try { receipt = await getInspectedInstall(requestID, options); }
      catch (error) {
        if (!(error instanceof PluginPlatformRequestError) || error.errorCode !== 'PLUGIN_EXECUTION_NOT_FOUND') throw error;
        throw new ExternalPackageInspectionTerminalError('Inspect the package again before installing');
      }
    } else receipt = await startOrReconcile();
    const deadline = Date.now() + 120_000;
    while (!['completed', 'failed', 'canceled', 'orphaned'].includes(receipt.execution.status)) {
      if (Date.now() >= deadline) throw new PluginPlatformRequestError('PLUGIN_INSTALL_INTERRUPTED', 'Installation is still being reconciled', {}, 'unknown');
      await waitForInstall(300, options.signal);
      receipt = await getInspectedInstall(requestID, options);
    }
    if (receipt.mutation_outcome !== 'committed') {
      if (receipt.mutation_outcome === 'not_committed') throw new ExternalPackageInspectionTerminalError('Inspect the package again after the failed installation');
      throw new PluginPlatformRequestError(pluginPlatformErrorCodes.find((code) => code === receipt.execution.failure_code) ?? 'PLUGIN_INSTALL_INTERRUPTED', 'Plugin installation did not commit', {}, receipt.mutation_outcome);
    }
    // The durable receipt owns the mutation outcome. Inventory is a subsequent
    // read and cannot change a committed installation into an unknown mutation.
    const installed = await listInstalledPlugins(options).catch(() => []);
    const plugin = installed.find((item) => item.plugin_instance_id === receipt.execution.plugin_instance_id && item.package_hash === receipt.package_sha256);
    return { plugin, operation: receipt };
  };

  const installExternalPackage = (inspection: ExternalPluginInspection, options: PluginRequestOptions = {}, automatic = false, permissions: readonly string[] = []): Promise<ExternalPluginCommitResult> => {
    const previous = requestByInspection.get(inspection.inspection_id);
    if (previous && (automatic !== previous.automatic || JSON.stringify([...permissions].sort()) !== JSON.stringify(previous.permissions))) return Promise.reject(new ExternalPackageInspectionTerminalError('The permission selection changed; inspect the package again'));
    const pending = activeInstalls.get(inspection.inspection_id);
    if (pending) return pending;
    const request = performInspectedInstall(inspection, options, automatic, permissions);
    const tracked = request.finally(() => {
      if (activeInstalls.get(inspection.inspection_id) === tracked) activeInstalls.delete(inspection.inspection_id);
    });
    activeInstalls.set(inspection.inspection_id, tracked);
    return tracked;
  };

  const listRecoverableData = (targetPluginInstanceID: string, options: PluginRequestOptions = {}) =>
    client.listRetainedData({ target_plugin_instance_id: targetPluginInstanceID }, options);
  const inspectRetainedRecovery = (request: PluginRetainedRecoveryInspectOptions, options: PluginRequestOptions = {}) =>
    client.inspectRetainedRecovery(request, options);
  const commitRetainedRecovery = (inspection: PluginRetainedRecoveryInspection, options: PluginRequestOptions = {}) =>
    client.commitRetainedRecovery(inspection, options);
  const getRetainedRecoveryStatus = (inspection: PluginRetainedRecoveryInspection, options: PluginRequestOptions = {}) =>
    client.getRetainedRecoveryStatus(inspection, options);

  const recoverEnabled = (options: PluginRequestOptions = {}) => client.recoverEnabled(options);
  const retryRecovery = (pluginInstanceID: string, options: PluginRequestOptions = {}) => (
    client.retryRecovery(pluginInstanceID, options)
  );
  const grantPermission = (
    command: Extract<PluginManagementCommand, { type: 'grant_permission' }>,
    options: PluginRequestOptions = {},
  ) => client.grantPermission({
    plugin_instance_id: command.pluginInstanceID,
    permission_id: command.permissionID,
    expected_policy_revision: command.expectedPolicyRevision,
    expected_management_revision: command.expectedManagementRevision,
    expected_revoke_epoch: command.expectedRevokeEpoch,
  }, options);

  const execute = async (
    command: Exclude<PluginManagementCommand, { type: 'install' }>,
    options: PluginRequestOptions = {},
  ) => {
    switch (command.type) {
      case 'enable':
        return client.enablePlugin({
          plugin_instance_id: command.pluginInstanceID,
          expected_management_revision: command.expectedManagementRevision,
        }, options);
      case 'disable':
        return client.disablePlugin({
          plugin_instance_id: command.pluginInstanceID,
          expected_management_revision: command.expectedManagementRevision,
          reason: 'user_disabled',
        }, options);
      case 'uninstall':
        return client.uninstallPlugin({
          plugin_instance_id: command.pluginInstanceID,
          expected_management_revision: command.expectedManagementRevision,
          delete_data: command.dataRetention === 'delete_data',
        }, options);
      case 'grant_permission':
        return grantPermission(command, options);
      case 'revoke_permission':
        return client.revokePermission({
          plugin_instance_id: command.pluginInstanceID,
          permission_id: command.permissionID,
          expected_policy_revision: command.expectedPolicyRevision,
          expected_management_revision: command.expectedManagementRevision,
          expected_revoke_epoch: command.expectedRevokeEpoch,
          reason: 'user_revoked',
        }, options);
      default:
        return assertNever(command);
    }
  };

  return Object.freeze({
    listConnections: (...args: Parameters<PluginPlatformClient['listConnections']>) => client.listConnections(...args),
    reviewConnection: (...args: Parameters<PluginPlatformClient['reviewConnection']>) => client.reviewConnection(...args),
    approveConnection: (...args: Parameters<PluginPlatformClient['approveConnection']>) => client.approveConnection(...args),
    cancelConnectionReview: (...args: Parameters<PluginPlatformClient['cancelConnectionReview']>) => client.cancelConnectionReview(...args),
    revokeConnection: (...args: Parameters<PluginPlatformClient['revokeConnection']>) => client.revokeConnection(...args),
    listInstalledPlugins,
    loadCachedMarketCatalog,
    refreshMarketCatalog,
    loadInventoryProjection,
    loadMarketDetail: loadPluginMarketDetail,
    inspectExternalPackage,
    previewInstalledUpdate: (pluginInstanceID: string, revision: number, options: PluginRequestOptions) => client.previewExternalPackage({ plugin_instance_id: pluginInstanceID, expected_management_revision: revision }, options),
    installExternalPackage,
    startInspectedInstall,
    listInspectedInstalls,
    getInspectedInstall,
    listInstallExecutionEvents,
    listRepositoryPlugins: (url: string, options: PluginRequestOptions = {}) => client.listRepositoryPlugins({ url, host: 'redeven' }, options),
    setAutomaticUpdates: (...args: Parameters<PluginPlatformClient['setAutomaticUpdates']>) => client.setAutomaticUpdates(...args),
    listRecoverableData,
    inspectRetainedRecovery,
    commitRetainedRecovery,
    getRetainedRecoveryStatus,
    recoverEnabled,
    retryRecovery,
    grantPermission,
    execute,
  });
}

async function withAbortTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
  parentSignal: AbortSignal | undefined,
  timeoutMS: number,
  label: string,
): Promise<T> {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort(parentSignal?.reason);
  if (parentSignal?.aborted) abortFromParent();
  else parentSignal?.addEventListener('abort', abortFromParent, { once: true });
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = globalThis.setTimeout(() => {
      const error = new Error(`${label} timed out`);
      controller.abort(error);
      reject(error);
    }, timeoutMS);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
    parentSignal?.removeEventListener('abort', abortFromParent);
  }
}

async function loadPluginMarketSnapshot(signal?: AbortSignal): Promise<PluginMarketSnapshot> {
  return fetchLocalApiJSON<PluginMarketSnapshot>(
    '/_redeven_proxy/api/plugins/market/catalog',
    { method: 'GET', signal },
  );
}

async function refreshPluginMarketSnapshot(signal?: AbortSignal): Promise<PluginMarketSnapshot> {
  return fetchLocalApiJSON<PluginMarketSnapshot>(
    '/_redeven_proxy/api/plugins/market/catalog/refresh',
    { method: 'POST', signal },
  );
}

export async function connectPluginMarketEventStream(args: {
  afterSeq: number;
  signal: AbortSignal;
  onEvent: (event: PluginMarketRefreshEvent) => void;
}): Promise<void> {
  for await (const frame of readSessionEvents(`/_redeven_proxy/api/plugins/market/catalog/events?after_seq=${encodeURIComponent(String(args.afterSeq))}`, { method: 'GET', signal: args.signal })) {
    if (!frame.data) continue;
    const event = normalizePluginMarketRefreshEvent(JSON.parse(frame.data));
    if (!event) throw new Error('Plugin market event stream returned an invalid event');
    args.onEvent(event);
  }
}

function normalizePluginMarketRefreshEvent(value: unknown): PluginMarketRefreshEvent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Partial<PluginMarketRefreshEvent>;
  if (!Number.isSafeInteger(candidate.seq) || Number(candidate.seq) <= 0
    || !Number.isSafeInteger(candidate.generation) || Number(candidate.generation) < -1
    || (candidate.state !== 'refreshing' && candidate.state !== 'ready' && candidate.state !== 'refresh_failed')
    || typeof candidate.stale !== 'boolean') return null;
  if (candidate.checked_at !== undefined && typeof candidate.checked_at !== 'string') return null;
  if (candidate.next_refresh_at !== undefined && typeof candidate.next_refresh_at !== 'string') return null;
  return candidate as PluginMarketRefreshEvent;
}

export async function loadPluginMarketDetail(pluginID: string, generation: number, signal?: AbortSignal): Promise<PluginMarketDetail> {
  if (!/^[a-z][a-z0-9._-]{0,127}$/.test(pluginID)) throw new Error('Invalid plugin id');
  if (!Number.isSafeInteger(generation) || generation < 0) throw new Error('Invalid plugin market generation');
  const response = await fetchLocalApiJSONResponse<PluginMarketDetail>(
    `/_redeven_proxy/api/plugins/market/plugins/${encodeURIComponent(pluginID)}?generation=${generation}`,
    await prepareLocalApiRequestInit({ signal }),
  );
  const meta = response.meta as { generation?: unknown } | undefined;
  return {
    ...response.data,
    ...(Number.isSafeInteger(meta?.generation) && (meta?.generation as number) >= 0
      ? { generation: meta?.generation as number }
      : {}),
  };
}

function assertNever(value: never): never {
  throw new Error(`Unsupported plugin lifecycle command: ${JSON.stringify(value)}`);
}

function waitForInstall(delay: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, delay);
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(signal?.reason); };
    signal?.addEventListener('abort', abort, { once: true });
  });
}
