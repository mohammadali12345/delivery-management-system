"use client";
// Waybill "cinematic" layer (experiment). Reuses the sign-in route language — a lit
// lane with a flowing dash, parcels easing along it, live stations — on the
// dashboard. Rules: transform / opacity / stroke-dashoffset only; one draw-in on
// load; the only continuous motion is the parcels and the live station, and both
// stop under prefers-reduced-motion. Data and links come from the caller.
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";
import { Area, ComposedChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { Num } from "./motion";

/* ───────── Treatment switch (scoped to the lab page) ───────── */

/** Puts the chosen treatment on <html data-lab> while this page is open; removed on leave. */
export function LabTheme({ treatment }: { treatment: string }) {
  useEffect(() => {
    const el = document.documentElement;
    el.dataset.lab = treatment;
    return () => {
      delete el.dataset.lab;
    };
  }, [treatment]);
  return null;
}

/* ───────── Pointer-lit surface ───────── */

/** A card whose light follows the pointer (one radial highlight, opacity-faded). */
export function Lit({ className, children, as: As = "div", href }: { className?: string; children: React.ReactNode; as?: "div" | "section"; href?: string }) {
  const ref = useRef<HTMLElement | null>(null);
  const frame = useRef(0);
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    });
  };
  const cls = cn("lab-lit", className);
  if (href) return <Link href={href} ref={(n) => { ref.current = n; }} onPointerMove={move} className={cls}>{children}</Link>;
  return <As ref={(n: HTMLElement | null) => { ref.current = n; }} onPointerMove={move} className={cls}>{children}</As>;
}

/* ───────── The route hero ───────── */

export type HeroStage = { key: string; label: string; count: number; hint: string; href?: string; icon: React.ReactNode };

const XS = [100, 300, 500, 700, 900];
const Y = 64;
// A gentle lane through the five stations: rises, dips, rises, dips (like the sign-in air lane).
const PATH = `M${XS[0]} ${Y} C 166 26, 233 26, ${XS[1]} ${Y} S 433 102, ${XS[2]} ${Y} S 633 26, ${XS[3]} ${Y} S 833 102, ${XS[4]} ${Y}`;

const NETWORK = {
  arcs: ["M40 260 Q 220 120 420 210", "M420 210 Q 610 60 820 150", "M120 60 Q 330 20 520 90", "M520 90 Q 760 200 970 70", "M260 300 Q 520 250 760 300"],
  dots: [[40, 260], [420, 210], [820, 150], [120, 60], [520, 90], [970, 70], [260, 300], [760, 300]] as [number, number][],
};

function Parcel({ dur, begin }: { dur: number; begin: number }) {
  return (
    <g className="lab-parcel">
      <g transform="translate(-6 -6)">
        <rect width="12" height="12" rx="2.5" fill="var(--parcel)" />
        <path d="M0 4.5h12M6 0v4.5" stroke="var(--hero-1)" strokeOpacity=".35" strokeWidth="1.2" />
      </g>
      <animateMotion dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" path={PATH} keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.45 0 0.55 1" />
      <animate attributeName="opacity" dur={`${dur}s`} begin={`${begin}s`} repeatCount="indefinite" values="0;1;1;0" keyTimes="0;0.06;0.94;1" />
    </g>
  );
}

/**
 * Where every package is, on a dark control-tower band: the five stations on one lit
 * lane, parcels travelling it, the out-for-delivery station breathing while drivers are
 * out. Hovering a station's figures lights its node. Phones get compact rows.
 */
export function RouteHero({ stages, total, liveKey, exceptions }: { stages: HeroStage[]; total: number; liveKey?: string; exceptions: { label: string; count: number; href?: string; tone: "danger" | "warning" }[] }) {
  const reduce = useReducedMotion();
  const [hover, setHover] = useState<number | null>(null);
  const live = exceptions.filter((e) => e.count > 0);
  return (
    <section className="lab-hero" aria-label="Shipment pipeline">
      {/* Shipment-network atmosphere (shown by treatments that use it): faint lanes between hubs */}
      <svg className="lab-network" viewBox="0 0 1000 320" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {NETWORK.arcs.map((d) => <path key={d} d={d} className="lab-arc" />)}
        {NETWORK.dots.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="2" className="lab-netdot" />)}
      </svg>
      <header className="relative flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 pt-5 sm:px-7 sm:pt-6">
        <div>
          <div className="text-meta font-medium text-[var(--hero-muted)]">Right now</div>
          <h2 className="mt-0.5 text-h3 font-semibold text-[var(--hero-text)]">Where every package is</h2>
        </div>
        <p className="text-meta text-[var(--hero-muted)]">
          <span className="wb-num text-ui font-semibold text-[var(--hero-text)]">{total.toLocaleString()}</span> in the network · counted from physical custody
        </p>
      </header>

      {/* Desktop: the lane */}
      <div className="relative hidden px-3 lg:block">
        <svg viewBox="0 0 1000 128" className="block h-auto w-full" aria-hidden>
          <defs>
            <linearGradient id="lab-lane" x1="0" x2="1">
              <stop offset="0" stopColor="var(--lane-a)" stopOpacity="0.35" />
              <stop offset="0.55" stopColor="var(--lane-a)" />
              <stop offset="1" stopColor="var(--lane-b)" />
            </linearGradient>
          </defs>
          <path d={PATH} fill="none" stroke="var(--hero-line)" strokeWidth="2" />
          <path d={PATH} fill="none" stroke="url(#lab-lane)" strokeWidth="2.5" strokeLinecap="round" pathLength={1} className="lab-draw" />
          {!reduce && <path d={PATH} fill="none" stroke="var(--lane-b)" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" className="lab-flow" />}
          {!reduce && [0, 3.4, 6.8].map((b) => <Parcel key={b} dur={10.2} begin={-b} />)}
          {stages.map((s, i) => {
            const on = hover === i;
            const isLive = s.key === liveKey && s.count > 0;
            return (
              <g key={s.key} transform={`translate(${XS[i]} ${Y})`} className="lab-node" style={{ animationDelay: `${180 + i * 90}ms` }}>
                {isLive && !reduce && <circle r="10" fill="var(--lane-b)" className="lab-breathe" />}
                <circle r={on ? 13 : 10} fill="var(--hero-2)" stroke={`var(--node-${i + 1})`} strokeWidth={on ? 3 : 2.5} style={{ transition: "r 160ms var(--ease-out), stroke-width 160ms" }} />
                <circle r={on ? 5.5 : 4} fill={`var(--node-${i + 1})`} style={{ transition: "r 160ms var(--ease-out)" }} />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Station figures: aligned under the nodes on desktop, rows on phones */}
      <ol className="relative grid grid-cols-1 gap-0 px-3 pb-3 pt-2 sm:px-4 lg:-mt-2 lg:grid-cols-5 lg:px-3 lg:pb-5 lg:pt-0">
        {/* phones and tablets: the same route, drawn vertically through the station dots */}
        <span className="pointer-events-none absolute bottom-7 start-[29px] top-7 w-[2px] rounded-full bg-[linear-gradient(var(--node-1),var(--node-5))] opacity-50 sm:start-[33px] lg:hidden" aria-hidden />
        {stages.map((s, i) => {
          const share = total ? Math.round((s.count / total) * 100) : 0;
          const body = (
            <>
              <span className="relative size-2.5 shrink-0 rounded-full ring-4 ring-[var(--hero-2)] lg:hidden" style={{ background: `var(--node-${i + 1})` }} aria-hidden />
              <span className="flex min-w-0 flex-1 items-center gap-1.5 text-body font-medium text-[var(--hero-muted)] lg:justify-center lg:text-meta">
                <span className="shrink-0 [&>svg]:size-3.5" aria-hidden>{s.icon}</span>
                <span className="truncate">{s.label}</span>
              </span>
              <span className="flex shrink-0 items-baseline gap-2 lg:mt-1 lg:justify-center">
                <span className="wb-fig text-h3 font-semibold leading-none text-[var(--hero-text)] lg:text-h1"><Num id={`lab-${s.key}`} value={s.count} /></span>
                <span className="wb-num w-8 text-end text-meta text-[var(--hero-muted)] lg:w-auto">{share}%</span>
              </span>
              <span className="mt-1 hidden truncate text-meta text-[var(--hero-muted)] lg:block lg:text-center">{s.hint}</span>
            </>
          );
          const cls = "lab-station flex items-center gap-3 rounded-[var(--r-md)] px-3 py-2.5 lg:block lg:px-2 lg:py-2";
          return (
            <li key={s.key} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
              {s.href ? <Link href={s.href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>}
            </li>
          );
        })}
      </ol>

      <div className="relative flex flex-wrap items-center gap-2 border-t border-[var(--hero-line)] px-5 py-3 sm:px-7">
        <span className="me-1 text-meta font-medium text-[var(--hero-muted)]">Needs a decision</span>
        {live.length === 0 ? (
          <span className="text-meta text-[var(--hero-text)]">Nothing waiting</span>
        ) : (
          live.map((e) => {
            const chip = (
              <>
                <span className={cn("size-1.5 rounded-full", e.tone === "danger" ? "bg-[var(--status-critical)]" : "bg-[var(--status-warning)]")} aria-hidden />
                {e.label}
                <span className="wb-num font-semibold text-[var(--hero-text)]">{e.count}</span>
              </>
            );
            return e.href ? <Link key={e.label} href={e.href} className="lab-chip">{chip}</Link> : <span key={e.label} className="lab-chip">{chip}</span>;
          })
        )}
      </div>
    </section>
  );
}

/* ───────── Main chart, interactive ───────── */

const noop = () => () => {};
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);
const tick = { fill: "var(--chart-axis)", fontSize: 11, fontFamily: "var(--font-plex-mono), ui-monospace, monospace" };
const day = (d: string, long = false) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", long ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short" });

/** A route-shaped loading state: a dashed lane drawing itself (static under reduced motion). */
export function ChartLoading({ height }: { height: number }) {
  return (
    <div className="relative grid place-items-center" style={{ height }} role="status" aria-label="Loading chart">
      <svg viewBox="0 0 400 80" className="h-16 w-2/3 max-w-sm" aria-hidden>
        <path d="M10 60 C 80 10, 120 10, 190 45 S 300 75, 390 20" fill="none" stroke="var(--border-strong)" strokeWidth="2" strokeDasharray="3 7" />
        <path d="M10 60 C 80 10, 120 10, 190 45 S 300 75, 390 20" fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" pathLength={1} className="lab-loading-lane" />
      </svg>
    </div>
  );
}

/**
 * Received vs delivered. Legend entries are buttons: hover or focus one to bring that
 * series forward and quiet the other. The crosshair tooltip shows both values and the
 * day's delivery ratio. Data animates smoothly when the period changes.
 */
export function VolumeLux({ data, height = 300 }: { data: { bucket: string; received: number; delivered: number }[]; height?: number }) {
  const mounted = useMounted();
  const reduce = useReducedMotion();
  const [focus, setFocus] = useState<"received" | "delivered" | null>(null);
  const totals = { received: data.reduce((a, d) => a + d.received, 0), delivered: data.reduce((a, d) => a + d.delivered, 0) };
  const dim = (k: "received" | "delivered") => (focus && focus !== k ? 0.18 : 1);
  const series = [
    { key: "delivered" as const, label: "Delivered", color: "var(--primary)" },
    { key: "received" as const, label: "Received", color: "var(--chart-ink)" },
  ];
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Series">
        {series.map((s) => (
          <button
            key={s.key}
            type="button"
            onPointerEnter={() => setFocus(s.key)}
            onPointerLeave={() => setFocus(null)}
            onFocus={() => setFocus(s.key)}
            onBlur={() => setFocus(null)}
            className={cn("lab-legend", focus === s.key && "is-on", focus && focus !== s.key && "opacity-50")}
          >
            <span className={cn("h-[3px] w-4 rounded-full", s.key === "received" && "lab-dash")} style={{ background: s.color }} aria-hidden />
            {s.label}
            <span className="wb-num font-semibold text-fg">{totals[s.key].toLocaleString()}</span>
          </button>
        ))}
      </div>
      <div className="mt-4" style={{ height }}>
        {!mounted ? (
          <ChartLoading height={height} />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="lab-area" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.28} />
                  <stop offset="70%" stopColor="var(--primary)" stopOpacity={0.04} />
                  <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
              <XAxis dataKey="bucket" tickFormatter={(d) => day(d)} tick={tick} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} minTickGap={28} />
              <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} width={40} />
              <Tooltip
                cursor={{ stroke: "var(--primary)", strokeOpacity: 0.35, strokeDasharray: "3 4" }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const row = payload[0]!.payload as { received: number; delivered: number };
                  return (
                    <div className="lab-tip">
                      <div className="mb-1.5 text-meta font-medium text-fg">{day(String(label), true)}</div>
                      {series.map((s) => (
                        <div key={s.key} className="flex items-center gap-2 py-px text-meta text-muted">
                          <span className="size-2 rounded-full" style={{ background: s.color }} />
                          {s.label}
                          <span className="wb-num ms-auto ps-6 font-semibold text-fg">{row[s.key]}</span>
                        </div>
                      ))}
                      <div className="mt-1.5 border-t border-border pt-1.5 text-cap text-subtle">{row.received ? `${Math.round((row.delivered / row.received) * 100)}% of the day's intake delivered` : "No intake that day"}</div>
                    </div>
                  );
                }}
              />
              <Line type="monotone" dataKey="received" stroke="var(--chart-ink)" strokeWidth={1.5} strokeDasharray="4 3" strokeOpacity={dim("received")} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)", fill: "var(--chart-ink)" }} isAnimationActive={!reduce} animationDuration={700} animationEasing="ease-out" />
              <Area type="monotone" dataKey="delivered" stroke="var(--primary)" strokeWidth={2.25} strokeOpacity={dim("delivered")} fill="url(#lab-area)" fillOpacity={dim("delivered")} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "var(--surface)", fill: "var(--primary)", className: "lab-active-dot" }} isAnimationActive={!reduce} animationDuration={900} animationEasing="ease-out" />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
