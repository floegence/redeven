import { createEffect, createMemo, createSignal, onCleanup, type Accessor } from 'solid-js';
import type { SysMonitorSnapshot } from '../protocol/redeven_v1';
import { isPermissionDeniedError } from '../utils/permission';

export type IslandDeviceReadings = Pick<SysMonitorSnapshot, 'cpuUsage' | 'networkSpeedSent' | 'networkSpeedReceived'>;
const refreshMs = 6000;

export function createIslandDeviceReadings(scope: Accessor<number | null>, wanted: Accessor<boolean>, read: () => Promise<IslandDeviceReadings & Pick<SysMonitorSnapshot, 'timestampMs'>>) {
  const [visible, setVisible] = createSignal(!document.hidden);
  const visibilityChanged = () => setVisible(!document.hidden);
  document.addEventListener('visibilitychange', visibilityChanged);
  onCleanup(() => document.removeEventListener('visibilitychange', visibilityChanged));
  const generation = createMemo(scope);
  const owner = createMemo(() => {
    if (generation() === null) return null;
    const [sample, publish] = createSignal<IslandDeviceReadings | null>(null);
    return { sample, publish, next: 0, denied: false, pending: null as Promise<void> | null };
  });
  createEffect(() => {
    const current = owner();
    if (!current || current.denied || !visible() || !wanted()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      current.pending ??= read().then(snapshot => {
        const { cpuUsage, networkSpeedSent, networkSpeedReceived } = snapshot;
        current.publish(snapshot.timestampMs > 0 && [cpuUsage, networkSpeedSent, networkSpeedReceived].every(value => Number.isFinite(value) && value >= 0)
          ? { cpuUsage, networkSpeedSent, networkSpeedReceived } : null);
      }).catch(error => {
        current.publish(null);
        current.denied = isPermissionDeniedError(error, 'read');
      }).finally(() => { current.pending = null; current.next = Date.now() + refreshMs; });
      await current.pending;
      if (!stopped && !current.denied) timer = setTimeout(refresh, refreshMs);
    };
    if (Date.now() >= current.next) current.publish(null);
    timer = setTimeout(refresh, Math.max(240, current.next - Date.now()));
    onCleanup(() => { stopped = true; clearTimeout(timer); });
  });
  return () => owner()?.sample() ?? null;
}
