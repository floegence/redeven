import { AppearanceError } from '../shared/appearanceChoice';
import { requireLocalUIBridgeURL } from './desktopSessionTransport';
import type { AppearanceRequest } from './desktopThemeState';
import { invalidateRuntimeFlowerAccessOnStatus, requestRuntimeFlowerHTTP } from './runtimeFlowerHTTP';
import type { StartupReport } from './startup';

type BridgeRecord = Readonly<{
  runtime_handle: object;
  session?: object;
  environment_id: string;
  startup: StartupReport;
}>;

const path = '/_redeven_proxy/api/personal-ui/client/desktop';

export function createLocalAppearanceRequest<Target extends { record: BridgeRecord }>(
  currentTarget: () => Promise<Target | null>,
  accessHeaders: (target: Target) => Promise<Record<string, string>>,
  accessCookies: Map<string, string>,
): AppearanceRequest {
  let binding: BridgeRecord | undefined;
  const ownerOf = (target: Target | null) => {
    const record = target?.record;
    if (!record || !binding || (binding.session ?? binding.runtime_handle) !== (record.session ?? record.runtime_handle)
      || binding.environment_id !== record.environment_id || binding.startup.local_ui_bridge_url !== record.startup.local_ui_bridge_url
      || binding.startup.local_ui_bridge_token !== record.startup.local_ui_bridge_token) binding = record;
    return binding;
  };
  return async (update, expectedOwner) => {
    const target = await currentTarget();
    const owner = ownerOf(target);
    if (!target || !owner) throw new AppearanceError('unavailable');
    if (expectedOwner && expectedOwner !== owner) throw new AppearanceError('changed');
    const base = requireLocalUIBridgeURL(target.record.startup);
    const headers = await accessHeaders(target);
    if (ownerOf(await currentTarget()) !== owner) throw new AppearanceError('changed');
    const response = await requestRuntimeFlowerHTTP(new URL(path, base), { method: update ? 'PUT' : 'GET', path, body: update }, { headers, timeoutMs: 15_000, maxBytes: 16 << 20 });
    invalidateRuntimeFlowerAccessOnStatus(accessCookies, base, response.status);
    if (response.status === 409) throw new AppearanceError('changed');
    if (response.status !== 200 || ownerOf(await currentTarget()) !== owner) throw new Error(`Local appearance not confirmed (${response.status})`);
    const result = JSON.parse(response.body);
    if (result?.ok !== true || !result.data || typeof result.data !== 'object' || Array.isArray(result.data)) throw new Error('Invalid Runtime appearance response');
    return { owner, entry: result.data.shell };
  };
}
