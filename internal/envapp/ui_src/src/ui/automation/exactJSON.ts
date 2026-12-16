// JSON values in automation definitions and inputs can be larger than an
// IEEE-754 number. Keep the token itself when Number would change its value.
type JSONWithSource = {
  parse(text: string, reviver: (key: string, value: unknown, context?: {source?: string}) => unknown): unknown;
  rawJSON(source: string): object;
  isRawJSON(value: unknown): boolean;
};
const exact = JSON as unknown as JSONWithSource;
export const rawNumber = (value: unknown) => exact.isRawJSON?.(value) === true;
export function parseAutomationJSON(text: string): unknown {
  return exact.parse(text, (_key, value, context) => {
    if (typeof value !== 'number') return value;
    if (!context?.source) {
      if (!Number.isSafeInteger(value) && Number.isInteger(value)) throw new RangeError('Unsafe integer');
      return value;
    }
    if (String(value) === context.source && (Number.isSafeInteger(value) || !Number.isInteger(value))) return value;
    return exact.rawJSON(context.source);
  });
}
