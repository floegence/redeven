export type HistoryUsage = { input: string; read: string; partial?: boolean; cache_partial?: boolean };
export type UsageWindow = { input: string; window: string; at: string; node?: string; step?: string; model?: string; provider?: string; attempt?: number };
export type Counts = HistoryUsage & {
  reasoning?: string; ordinary: string; write: string; output: string; execution: string; covered: string; hits: string;
  recorded: boolean; output_partial?: boolean; peak_partial?: boolean; peak?: UsageWindow;
};
export type UsageAttempt = Counts & { id: string; number: number; state: string; model?: string; provider?: string; mixed?: boolean; confirmed?: UsageWindow; estimate?: UsageWindow };
export type UsageStep = Counts & { id: string; node_id: string; label?: string; item_id?: string; attempts: UsageAttempt[] };
export type RunUsage = Counts & {
  run_id: string; at: string; steps: UsageStep[]; total: number; max: string; retries: number;
  previous?: Counts & { at: string; retries: number };
};
export type Order = 'input' | 'miss';
export const unavailable = '—';
export function numbers(locale: string) {
  const exact = new Intl.NumberFormat(locale);
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 4 });
  const decimal = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const count = (n: string | bigint) => exact.format(BigInt(n));
  const short = (n: string) => BigInt(n) >= 100000n ? compact.format(BigInt(n)) : count(n);
  // Divide once, rounding in integer space even at a half-tenth boundary.
  function fraction(n: bigint, d: bigint, unit = '%', signed = false) {
    if (d <= 0n) return unavailable;
    const tenths = ((n < 0n ? -n : n) * 1000n + d / 2n) / d;
    const sign = tenths === 0n ? '' : n < 0n ? '−' : signed ? '+' : '';
    const value = tenths > BigInt(Number.MAX_SAFE_INTEGER) ? count(tenths / 10n) : decimal.format(Number(tenths) / 10);
    return sign + value + unit;
  }
  const rate = (v: HistoryUsage) => v.cache_partial || v.partial ? unavailable : fraction(BigInt(v.read), BigInt(v.input));
  const delta = (v: Counts, old: Counts) => fraction(BigInt(v.input) - BigInt(old.input), BigInt(old.input), '%', true);
  const points = (v: Counts, old: Counts, unit: string) => v.cache_partial || old.cache_partial ? unavailable : fraction(BigInt(v.read) * BigInt(old.input) - BigInt(old.read) * BigInt(v.input), BigInt(old.input) * BigInt(v.input), ' ' + unit, true);
  const peak = (p?: UsageWindow) => p ? fraction(BigInt(p.input), BigInt(p.window)) : unavailable;
  return { count, short, rate, delta, points, peak };
}
export const metric = (v: Counts, order: Order) => !v.recorded || (order === 'miss' && v.cache_partial) ? undefined : order === 'input' ? v.input : String(BigInt(v.input) - BigInt(v.read));
export function width(n: string | bigint, max: string) {
  return (BigInt(max) > 0n ? Number(BigInt(n) * 100000n / BigInt(max)) / 1000 : 0) + '%';
}
