import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The Waybill type scale (globals.css @theme --text-*) must be known as font sizes;
// otherwise tailwind-merge treats e.g. "text-h2" as a colour and drops it next to "text-muted".
const twMerge = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: ["cap", "meta", "body", "ui", "lead", "h3", "h2", "h1", "display"] }] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const BUSINESS_TZ = "Asia/Beirut";

const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: BUSINESS_TZ });
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: BUSINESS_TZ,
});
const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: BUSINESS_TZ });

export const formatDate = (d: Date | string) => dateFmt.format(new Date(d));
export const formatDateTime = (d: Date | string) => dateTimeFmt.format(new Date(d));
export const formatTime = (d: Date | string) => timeFmt.format(new Date(d));

export function formatRelative(d: Date | string, now = new Date()) {
  const diff = (now.getTime() - new Date(d).getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return formatDate(d);
}

export const formatNumber = (n: number) => new Intl.NumberFormat("en-US").format(n);

export function formatPercent(n: number | null, digits = 1) {
  return n === null || Number.isNaN(n) ? "—" : `${(n * 100).toFixed(digits)}%`;
}

/** Offset of a time zone from UTC at a given instant, in minutes. */
function tzOffsetMinutes(at: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return (asUtc - at.getTime()) / 60000;
}

/** Start of the business day (Beirut time) containing `at`, as a UTC instant. */
export function startOfBusinessDay(at = new Date(), tz = BUSINESS_TZ) {
  const offset = tzOffsetMinutes(at, tz);
  const local = new Date(at.getTime() + offset * 60000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - tzOffsetMinutes(local, tz) * 60000);
}

export function addDays(d: Date, n: number) {
  return new Date(d.getTime() + n * 86400000);
}

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
}

export type SearchParams = Record<string, string | string[] | undefined>;
export const sp = (params: SearchParams, key: string) => {
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
};

/** "YYYY-MM-DD" → start of that business day (Beirut) as a UTC instant, or undefined if invalid. */
export function parseBusinessDate(v: string | undefined): Date | undefined {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const noon = new Date(`${v}T12:00:00Z`);
  return Number.isNaN(noon.getTime()) ? undefined : startOfBusinessDay(noon);
}
