const DEFAULT_LOG_TEXT_RUNES = 256;

export function safeLogText(value: unknown, maxRunes = DEFAULT_LOG_TEXT_RUNES): string {
  const normalized = String(value).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').trim();
  const limit = Number.isSafeInteger(maxRunes) && maxRunes > 0 ? maxRunes : DEFAULT_LOG_TEXT_RUNES;
  const runes = Array.from(normalized);
  return runes.length > limit ? `${runes.slice(0, limit).join('')}...` : normalized;
}
