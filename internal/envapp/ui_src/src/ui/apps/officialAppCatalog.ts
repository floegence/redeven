import { resolveAppCategory } from '@floegence/redevplugin-contracts';
import type {
  OfficialAppCatalogItem,
  OfficialAppPermission,
  AppMarketInstallPreview,
  AppMarketSnapshot,
  AppAuthorPresentation,
  AppMarketDetail,
} from './appTypes';
import { resolvePresentation, validateGitHubAppIdentity } from '@floegence/redevplugin-contracts';

export function officialAppCatalog(
  snapshot?: AppMarketSnapshot,
): readonly OfficialAppCatalogItem[] {
  return Object.freeze(snapshot ? projectMarketSnapshot(snapshot) : []);
}

const SHA256_DIGEST = /^sha256:[0-9a-f]{64}$/u;

function normalizedInstallPreview(
  plugin: AppMarketSnapshot['apps'][number],
): AppMarketInstallPreview | undefined {
  const preview = plugin.latest.install_preview;
  if (!preview || !preview.security_summary || !Array.isArray(preview.security_summary.permissions)) return undefined;
  if (!SHA256_DIGEST.test(preview.release_identity_digest)
    || !SHA256_DIGEST.test(preview.manifest_sha256)
    || !SHA256_DIGEST.test(preview.contract_set_sha256)
    || !SHA256_DIGEST.test(preview.summary_sha256)) return undefined;
  const release = preview.release;
  if (!release || release.app_id !== plugin.app_id || release.publisher_id !== plugin.publisher_id
    || release.channel !== plugin.latest.channel || release.version !== plugin.latest.version) return undefined;
  try { validateGitHubAppIdentity(release.source.repository_id, release.publisher_id, release.app_id); }
  catch { return undefined; }
  return preview;
}

function normalizedPermissions(
  preview: AppMarketInstallPreview,
): readonly OfficialAppPermission[] {
  const byID = new Map<string, OfficialAppPermission>();
  for (const permission of preview.security_summary.permissions) {
    if (!/^[a-z][a-z0-9._:-]{0,127}$/u.test(permission.permission_id)) continue;
    const group = permissionGroup(permission.permission_id, permission.effects);
    const current = byID.get(permission.permission_id);
    if (!current) {
      byID.set(permission.permission_id, {
        permissionID: permission.permission_id,
        group,
        requiredToOpen: permission.required === true,
        methods: [],
      });
      continue;
    }
    byID.set(permission.permission_id, {
      ...current,
      requiredToOpen: current.requiredToOpen || permission.required === true,
      group: current.group === 'other' ? group : current.group,
    });
  }
  return [...byID.values()];
}

function permissionGroup(
  permissionID: string,
  effects: readonly string[],
): OfficialAppPermission['group'] {
  if (permissionID === 'network.client' || permissionID.startsWith('network.')) return 'network';
  if (effects.includes('delete')) return 'delete';
  if (effects.includes('execute')) return 'execute';
  if (effects.includes('write')) return 'write';
  if (effects.includes('read')) return 'read';
  return 'other';
}

export function resolveAppPresentation(
  item: OfficialAppCatalogItem,
  requestedLocale: string,
): ReturnType<typeof resolvePresentation> | undefined {
  if (!item.presentation) return undefined;
  return resolvePresentation(compactPresentationCatalog(item.presentation), requestedLocale);
}

export function resolveAuthorPresentation(
  presentation: AppAuthorPresentation | AppMarketDetail['presentation'],
  requestedLocale: string,
): ReturnType<typeof resolvePresentation> {
  return resolvePresentation(fullPresentationCatalog(presentation), requestedLocale);
}

function compactPresentationCatalog(presentation: OfficialAppCatalogItem['presentation']) {
  if (!presentation) throw new Error('Official plugin catalog item is missing manifest presentation');
  return {
    default_locale: presentation.default_locale,
    locales: presentation.locales.map((locale) => ({
      locale: locale.locale,
      app_name: locale.app_name,
      ...(locale.publisher_name ? { publisher_name: locale.publisher_name } : {}),
      summary: locale.summary,
      description: [],
      highlights: [],
      keywords: [...locale.keywords],
      surfaces: [],
      settings: [],
    })),
  };
}

function validatedMarketIcon(
  icon: AppMarketSnapshot['apps'][number]['presentation']['icon'],
  appID: string,
): string | undefined {
  if (!icon || !Number.isSafeInteger(icon.width) || !Number.isSafeInteger(icon.height)
    || icon.width < 1 || icon.width > 512 || icon.height < 1 || icon.height > 512
    || (icon.media_type !== 'image/png' && icon.media_type !== 'image/webp')
    || !/^[0-9a-f]{64}$/.test(icon.sha256)
    || !/^[a-z][a-z0-9._-]{0,127}$/.test(appID)
    || !icon.url.startsWith('/') || icon.url.startsWith('//')) return undefined;
  try {
    const marketOrigin = 'https://plugin-market.invalid';
    const url = new URL(icon.url, marketOrigin);
    const digests = url.searchParams.getAll('sha256');
    if (url.origin !== marketOrigin || url.pathname !== `/v1/apps/${appID}/icon`
      || url.hash || [...url.searchParams.keys()].length !== 1 || digests.length !== 1
      || digests[0] !== icon.sha256) return undefined;
    return `/_redeven_proxy/api/app-market/apps/${appID}/icon?sha256=${icon.sha256}`;
  } catch {
    return undefined;
  }
}

function fullPresentationCatalog(presentation: AppAuthorPresentation | AppMarketDetail['presentation']) {
  return {
    default_locale: presentation.default_locale,
    locales: presentation.locales.map((locale) => ({
      locale: locale.locale,
      app_name: locale.app_name,
      ...(locale.publisher_name ? { publisher_name: locale.publisher_name } : {}),
      summary: locale.summary,
      description: [...locale.description],
      highlights: [...locale.highlights],
      keywords: [...locale.keywords],
      surfaces: locale.surfaces.map((surface) => ({ surface_id: surface.surface_id, label: surface.label })),
      settings: locale.settings.map((setting) => ({
        key: setting.key,
        label: setting.label,
        options: setting.options.map((option) => ({ value: option.value, label: option.label })),
      })),
    })),
  };
}

function projectMarketSnapshot(snapshot: AppMarketSnapshot): OfficialAppCatalogItem[] {
  if (snapshot.schema_version !== 'redeven.app_market_snapshot.v1'
    || !Number.isSafeInteger(snapshot.generation)
    || snapshot.generation < 0
    || !Array.isArray(snapshot.apps)) {
    throw new Error('Plugin market snapshot metadata is invalid');
  }
  return snapshot.apps.flatMap((plugin) => {
    const installPreview = normalizedInstallPreview(plugin);
    if (plugin.latest.channel !== 'stable' || !installPreview) return [];
    const release = installPreview.release;
    if (release.publisher_id !== plugin.publisher_id
      || release.app_id !== plugin.app_id
      || release.channel !== plugin.latest.channel
      || release.version !== plugin.latest.version) return [];
    const presentation = plugin.presentation;
    if (!presentation) return [];
    const defaultLocale = presentation.locales.find((locale) => locale.locale === presentation.default_locale);
    if (!defaultLocale) return [];
    return [{
      adoption: plugin.adoption,
      updatedAt: plugin.updated_at,
      appID: plugin.app_id,
      publisherID: plugin.publisher_id,
      sourceKind: plugin.source_kind,
      appInstanceID: `catalog_${plugin.publisher_id}_${plugin.app_id}`,
      displayName: defaultLocale.app_name,
      description: defaultLocale.summary,
      presentation,
      publisher: defaultLocale.publisher_name ?? plugin.publisher_id,
      marketGeneration: snapshot.generation,
      latestVersion: plugin.latest.version,
      stableVersion: plugin.latest.version,
      rolloutState: marketRolloutState(plugin.latest.availability_status),
      iconURL: validatedMarketIcon(presentation.icon, plugin.app_id),
      iconFallback: 'generic' as const,
      category: resolveAppCategory(plugin.categories[0]),
      searchKeywords: [...new Set(presentation.locales.flatMap((locale) => locale.keywords))],
      permissions: normalizedPermissions(installPreview),
      installPreview,
      distribution: {
        installSource: {
          sourceKind: 'github_repository' as const,
          url: `https://github.com/${release.source.repository_owner}/${release.source.repository_name}`,
          tag: release.source.tag,
          appID: release.app_id,
          repositoryID: String(release.source.repository_id),
          releaseID: String(release.source.release_id),
          assetID: String(release.asset.asset_id),
          expected: installPreview,
          permissionOptions: plugin.install_permission_options ?? [],
        },
      },
    }];
  });
}

function marketRolloutState(status: 'visible' | 'disabled' | 'revoked'): OfficialAppCatalogItem['rolloutState'] {
  if (status === 'visible') return 'stable';
  return status;
}
