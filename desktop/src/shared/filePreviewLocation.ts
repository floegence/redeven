export type FilePreviewLocation = Readonly<{ line: number; column?: number; endLine?: number }> | Readonly<{ heading: string }>;

export function isFilePreviewLocation(value: unknown): value is FilePreviewLocation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = Object.entries(value);
  if ('heading' in value) return fields.length === 1 && typeof value.heading === 'string' && !!value.heading && value.heading.length <= 1024 && !/\p{Cc}/u.test(value.heading);
  return 'line' in value && fields.every(([key, number]) => ['line', 'column', 'endLine'].includes(key) && Number.isSafeInteger(number) && number > 0)
    && (!('endLine' in value) || Number(value.endLine) >= Number(value.line));
}
