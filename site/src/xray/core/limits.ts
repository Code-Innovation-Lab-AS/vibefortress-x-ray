/* D-699: what X-ray accepts. Checked before any heavy work. */
export const MB = 1024 * 1024;
export const LIMITS = {
  fileBytes: 50 * MB,
  pastedTextBytes: 5 * MB,
  pdfPages: 500,
  unpackedBytes: 300 * MB,
  zipRatio: 100,
  zipEntries: 10_000,
  imagePixels: 40_000_000,
  phoneWarningBytes: 20 * MB,
  /** Characters of hidden text shown before "show all" (the report keeps it whole). */
  previewChars: 600,
} as const;

export type Refusal = { code: "too-large" | "text-too-large" | "unknown-type" | "empty"; limit?: number };

export function checkSize(bytes: number, isText: boolean): Refusal | null {
  if (bytes === 0) return { code: "empty" };
  if (isText && bytes > LIMITS.pastedTextBytes) return { code: "text-too-large", limit: LIMITS.pastedTextBytes };
  if (bytes > LIMITS.fileBytes) return { code: "too-large", limit: LIMITS.fileBytes };
  return null;
}
