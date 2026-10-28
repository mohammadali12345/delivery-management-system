import type { SearchParams } from "./utils";

/** Builds `path?…` from current params plus updates (null/"" removes a key). Resets page unless given. */
export function withParams(path: string, current: SearchParams, updates: Record<string, string | number | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(current)) {
    const val = Array.isArray(v) ? v[0] : v;
    if (val !== undefined && val !== "") p.set(k, val);
  }
  if (!("page" in updates)) p.delete("page");
  for (const [k, v] of Object.entries(updates)) {
    if (v === null || v === undefined || v === "") p.delete(k);
    else p.set(k, String(v));
  }
  const qs = p.toString();
  return qs ? `${path}?${qs}` : path;
}

export function parsePage(v: string | undefined, max = 10_000) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : 1;
}
