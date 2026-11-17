// How each recorded scan result is presented. Shared by server and scanner UI.
import type { ScanResult } from "@/generated/prisma/enums";

export type ScanTone = "ok" | "warn" | "error";

export const SCAN_RESULT_META: Record<ScanResult, { label: string; tone: ScanTone }> = {
  OK: { label: "Scanned", tone: "ok" },
  NOT_EXPECTED: { label: "Not on list", tone: "warn" },
  DUPLICATE: { label: "Duplicate", tone: "warn" },
  INVALID_STATE: { label: "Wrong status", tone: "error" },
  WRONG_MERCHANT: { label: "Wrong merchant", tone: "error" },
  AMBIGUOUS: { label: "Ambiguous", tone: "error" },
  WRONG_BATCH: { label: "Other driver", tone: "error" },
  UNKNOWN: { label: "Unknown", tone: "error" },
};

/** Results that moved the package (custody changed). */
export const ACCEPTED_RESULTS: readonly ScanResult[] = ["OK", "NOT_EXPECTED"];
