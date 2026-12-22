const MIB = 1024 * 1024

export const LIMITS = {
  emailChars: 254,
  passwordMin: 12,
  passwordMax: 256,
  nameChars: 80,
  notesChars: 2000,
  receiptBytes: 10 * MIB,
  /** The smallest growth budget on any device; the device's own budget is in `src/lib/capacity.ts`. */
  databaseBudgetBytes: 48 * MIB,
  databaseWarnBytes: 36 * MIB,
  /** The fixed backup file cap of 1.3.0–1.6.0. Every device still accepts files this large, and in-memory JSON parsing stops here. */
  importFileBytes: 72 * MIB,
  /** `ENGINE_MAX_BYTES` in `src/lib/capacity.ts` plus the GCM tag: no device can open a larger vault. */
  ciphertextBytes: 640 * MIB + 16,
  /** Holds a receipt of `receiptBytes` as base64 (14 MiB) with the rest of its row. */
  sqliteValueBytes: 16 * MIB,
  jsonDepth: 8,
  wraps: 256,
  grants: 64,
  openInvites: 20,
} as const

/**
 * The largest backup a restore accepts: the device budget as a file, never less than `importFileBytes`. The budget
 * itself has no such floor so the health check can report low storage; a restore that runs out of room fails in one
 * IndexedDB transaction and leaves the stored vault as it was.
 */
export function restoreLimitBytes(budgetFileBytes: number): number {
  return Math.max(budgetFileBytes, LIMITS.importFileBytes)
}

export function formatMiB(bytes: number): string {
  return `${Math.round(bytes / MIB)} MB`
}

/** Megabytes below a gigabyte, rounded down; one decimal above. */
export function formatBytes(bytes: number): string {
  const mib = bytes / MIB
  if (mib >= 1024) return `${(mib / 1024).toFixed(1)} GB`
  return `${Math.max(1, Math.floor(mib))} MB`
}
