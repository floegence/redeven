import { pivotData, type Values, type Pivot } from './sheetAnalysis';
import type { Label } from './workspace';
export type PivotRequest = {
  token: number;
  p: Pivot;
  slice?: string;
  labels: Partial<Record<Label, string>>;
  source?: { values: Values; raw: Record<string, string> };
};
let source: PivotRequest['source'];
self.onmessage = ({ data }: { data: PivotRequest }) => {
  if (data.source) source = data.source;
  if (!source) throw new Error('Missing pivot source');
  const { token, p, slice, labels } = data;
  const result = pivotData(p, source.values, { slice, raw: source.raw, t: (k) => labels[k]! });
  self.postMessage({ token, result });
};
