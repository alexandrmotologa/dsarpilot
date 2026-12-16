export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_TRANSCRIPT_CHARS = 25_000;
export const MAX_RECORDS_PER_SOURCE = 500;

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) and quotes per RFC 4180.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const needsFormulaGuard = /^[=+\-@\t\r]/.test(raw);
  const safe = needsFormulaGuard ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
