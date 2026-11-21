"use client";
// Waybill charts. One y-axis per chart, 2 px lines, thin rounded bars, a legend with
// values for every multi-series chart, crosshair / per-bar tooltips. Hierarchy: the
// volume chart is the main chart; the others are compact. One accent (petrol) per
// chart; green / red only where the series *are* states (delivered, failed).
// USD and LBP are never drawn on the same axis.
import { useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtMoney, moneyParts } from "./format";
import { cn } from "@/lib/utils";

const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

export type Grain = "day" | "week" | "month";
const fmtBucket = (d: string, g: Grain, long = false) => {
  const date = new Date(`${d}T12:00:00Z`);
  if (g === "month") return date.toLocaleDateString("en-GB", { month: long ? "long" : "short", year: long ? "numeric" : "2-digit" });
  const s = date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return g === "week" ? (long ? `Week of ${s}` : s) : long ? date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : s;
};
const tick = { fill: "var(--chart-axis)", fontSize: 11, fontFamily: "var(--font-plex-mono), ui-monospace, monospace" };
const compact = (n: number) => (Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : Math.abs(n) >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString());

type TipRow = { label: string; value: string; color: string };
function TipBox({ title, rows, foot }: { title: string; rows: TipRow[]; foot?: string }) {
  return (
    <div className="min-w-[188px] rounded-[var(--r-md)] border border-border bg-surface px-3 py-2.5 text-meta shadow-[var(--highlight),var(--shadow-lg)]">
      <div className="mb-1.5 font-medium text-fg">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 py-px text-muted">
          <span className="size-2 rounded-[2px]" style={{ background: r.color }} />
          <span>{r.label}</span>
          <span className="wb-num ms-auto ps-4 font-medium text-fg">{r.value}</span>
        </div>
      ))}
      {foot && <div className="mt-1.5 border-t border-border pt-1.5 text-subtle">{foot}</div>}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; value?: string; line?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-meta">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5 text-muted">
          <span className={cn(i.line ? "h-[2px] w-3 rounded-full" : "size-2.5 rounded-[3px]")} style={{ background: i.color }} aria-hidden />
          {i.label}
          {i.value !== undefined && <span className="wb-num font-medium text-fg">{i.value}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Orders received vs delivered per period. */
const RECEIVED = "var(--chart-ink)";
const DELIVERED = "var(--primary)";

export function VolumeChart({ data, grain }: { data: { bucket: string; received: number; delivered: number }[]; grain: Grain }) {
  const mounted = useMounted();
  const reduce = useReducedMotion();
  const total = (k: "received" | "delivered") => data.reduce((a, d) => a + d[k], 0).toLocaleString();
  return (
    <div>
      <Legend items={[{ label: "Delivered", color: DELIVERED, value: total("delivered"), line: true }, { label: "Received", color: RECEIVED, value: total("received"), line: true }]} />
      <div className="mt-4 h-[220px] sm:h-[300px]">
        {mounted && (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 6, right: 6, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="v2-received" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={DELIVERED} stopOpacity={0.16} />
                  <stop offset="100%" stopColor={DELIVERED} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={(d) => fmtBucket(d, grain)} tick={tick} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} minTickGap={24} />
              <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} width={44} tickFormatter={compact} />
              <Tooltip
                cursor={{ stroke: "var(--border-strong)" }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <TipBox
                      title={fmtBucket(String(label), grain, true)}
                      rows={[
                        { label: "Delivered", value: String(payload.find((p) => p.dataKey === "delivered")?.value ?? 0), color: DELIVERED },
                        { label: "Received", value: String(payload.find((p) => p.dataKey === "received")?.value ?? 0), color: RECEIVED },
                      ]}
                    />
                  ) : null
                }
              />
              <Line type="monotone" dataKey="received" stroke={RECEIVED} strokeWidth={1.5} strokeDasharray="4 3" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)", fill: RECEIVED }} isAnimationActive={!reduce} animationDuration={400} />
              <Area type="monotone" dataKey="delivered" stroke={DELIVERED} strokeWidth={2} fill="url(#v2-received)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)", fill: DELIVERED }} isAnimationActive={!reduce} animationDuration={400} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

/** Delivered vs failed attempts per period (stacked), success rate in the tooltip. */
export function PerformanceChart({ data, grain, height = 160 }: { data: { bucket: string; delivered: number; failed: number; cancelled: number }[]; grain: Grain; height?: number }) {
  const mounted = useMounted();
  const reduce = useReducedMotion();
  return (
    <div>
      <Legend
        items={[
          { label: "Delivered", color: "var(--status-good)", value: data.reduce((a, d) => a + d.delivered, 0).toLocaleString() },
          { label: "Failed attempts", color: "var(--status-critical)", value: data.reduce((a, d) => a + d.failed, 0).toLocaleString() },
        ]}
      />
      <div className="mt-3" style={{ height }}>
        {mounted && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 6, right: 2, left: -20, bottom: 0 }} barCategoryGap="24%">
              <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={(d) => fmtBucket(d, grain)} tick={tick} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} minTickGap={24} />
              <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} width={40} tickFormatter={compact} tickCount={3} />
              <Tooltip
                cursor={{ fill: "var(--surface-3)", opacity: 0.6 }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]!.payload as { delivered: number; failed: number; cancelled: number };
                  const rate = row.delivered + row.cancelled > 0 ? `${Math.round((row.delivered / (row.delivered + row.cancelled)) * 100)}% success (delivered ÷ delivered + cancelled)` : "No completed deliveries";
                  return <TipBox title={fmtBucket(String(label), grain, true)} rows={[{ label: "Delivered", value: String(row.delivered), color: "var(--status-good)" }, { label: "Failed attempts", value: String(row.failed), color: "var(--status-critical)" }]} foot={rate} />;
                }}
              />
              <Bar dataKey="delivered" stackId="a" fill="var(--status-good)" stroke="var(--surface)" strokeWidth={1} isAnimationActive={!reduce} animationDuration={400} />
              <Bar dataKey="failed" stackId="a" fill="var(--status-critical)" stroke="var(--surface)" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={!reduce} animationDuration={400} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

/** COD recorded as collected, one currency at a time (never summed across currencies). */
export function CodChart({ data, grain, totals, height = 180 }: { data: { bucket: string; USD: number; LBP: number }[]; grain: Grain; totals: { currency: "USD" | "LBP"; amount: string; count: number }[]; height?: number }) {
  const mounted = useMounted();
  const reduce = useReducedMotion();
  const available = (["USD", "LBP"] as const).filter((c) => totals.some((t) => t.currency === c));
  const [cur, setCur] = useState<"USD" | "LBP">(available[0] ?? "USD");
  const t = totals.find((x) => x.currency === cur);
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-1.5">
            <span className="wb-code text-ui font-medium text-subtle">{cur}</span>
            <span className="wb-fig text-h2 font-semibold">{moneyParts(t?.amount ?? "0", cur).figure}</span>
          </div>
          <div className="text-meta text-muted">{t ? `${t.count.toLocaleString()} deliveries` : "No deliveries"} paid in {cur}</div>
        </div>
        <div className="inline-flex rounded-[var(--r-md)] border border-border bg-surface-3/70 p-[3px]" role="tablist" aria-label="Currency">
          {(["USD", "LBP"] as const).map((c) => (
            <button key={c} type="button" role="tab" aria-selected={cur === c} onClick={() => setCur(c)} className={cn("wb-code h-7 rounded-[var(--r-sm)] px-3 text-meta font-medium transition-colors", cur === c ? "bg-surface text-fg shadow-[var(--highlight),var(--shadow-sm)]" : "text-muted hover:text-fg")}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3" style={{ height }}>
        {mounted && (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 6, right: 2, left: -6, bottom: 0 }} barCategoryGap="24%">
              <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={(d) => fmtBucket(d, grain)} tick={tick} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} minTickGap={24} />
              <YAxis tick={tick} axisLine={false} tickLine={false} width={52} tickFormatter={compact} tickCount={4} />
              <Tooltip
                cursor={{ fill: "var(--surface-3)", opacity: 0.6 }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? <TipBox title={fmtBucket(String(label), grain, true)} rows={[{ label: "COD collected", value: fmtMoney(String(payload[0]!.value ?? 0), cur), color: "var(--primary)" }]} /> : null
                }
              />
              <Bar dataKey={cur} fill="var(--primary)" radius={[3, 3, 0, 0]} isAnimationActive={!reduce} animationDuration={400} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

/** Tiny trend line beside a figure (the figure is the value; this only shows its shape). */
export function Spark({ values, color = "var(--chart-ink)" }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const w = 96;
  const h = 28;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 2 - (v / max) * (h - 4)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-7 w-24" aria-hidden preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
