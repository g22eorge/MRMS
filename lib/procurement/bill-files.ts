/** How many papers one bill keeps: the supplier's invoice, a delivery note, a corrected copy. */
export const BILL_FILES_PER_BILL = 10;

/** "240 KB", "1.4 MB". */
export function fileSizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
