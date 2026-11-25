"use client";
// Midnight Logistics motion layer (approved direction, used by the dashboard). Reuses the sign-in route language — a lit
// lane with a flowing dash, parcels easing along it, live stations — on the
// dashboard. Rules: transform / opacity / stroke-dashoffset only; one draw-in on
// load; the only continuous motion is the parcels and the live station, and both
// stop under prefers-reduced-motion. Data and links come from the caller.
import Link from "next/link";
import { cloneElement, isValidElement, useId, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";
import { Area, ComposedChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { Num } from "./motion";

/* ───────── Pointer-lit surface ───────── */

/** A card whose light follows the pointer (one radial highlight, opacity-faded). */
/** Tones a lit surface can glow in on hover: the colour of what the card counts. */
export type Tone = "green" | "red" | "amber" | "cyan" | "blue" | "teal";

export function Lit({ className, children, as: As = "div", href, tone }: { className?: string; children: React.ReactNode; as?: "div" | "section"; href?: string; tone?: Tone }) {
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
  const cls = cn("mn-lit", className);
  if (href) return <Link href={href} ref={(n) => { ref.current = n; }} onPointerMove={move} className={cls} data-tone={tone}>{children}</Link>;
  return <As ref={(n: HTMLElement | null) => { ref.current = n; }} onPointerMove={move} className={cls} data-tone={tone}>{children}</As>;
}

/* ───────── The route hero ───────── */

export type HeroStage = { key: string; label: string; count: number; hint: string; href?: string; icon: React.ReactNode };

// Each station lights in the colour of its state on hover.
const STAGE_TONE: Record<string, Tone> = { pending: "amber", transit: "blue", warehouse: "blue", out: "cyan", delivered: "green" };

const XS = [100, 300, 500, 700, 900];
const Y = 64;
// A gentle lane through the five stations: rises, dips, rises, dips (like the sign-in air lane).
const PATH = `M${XS[0]} ${Y} C 166 26, 233 26, ${XS[1]} ${Y} S 433 102, ${XS[2]} ${Y} S 633 26, ${XS[3]} ${Y} S 833 102, ${XS[4]} ${Y}`;

// The shipment network behind the route (image-3 atmosphere): lanes between hubs, each
// with a comet of light that travels it now and then.
const NETWORK = {
  arcs: [
    "M-20 250 Q 180 120 380 200", "M380 200 Q 560 70 760 140", "M760 140 Q 900 60 1030 110", "M90 70 Q 300 10 500 95",
    "M500 95 Q 700 190 900 260", "M180 330 Q 420 240 640 300", "M380 200 Q 470 290 640 300", "M500 95 Q 620 30 760 140",
  ],
  hubs: [[380, 200], [760, 140], [90, 70], [500, 95], [900, 260], [640, 300]] as [number, number][],
};

function Parcel({ dur, begin }: { dur: number; begin: number }) {
  return (
    <g className="mn-parcel">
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
    <section className="mn-hero" aria-label="Shipment pipeline">
      {/* Shipment-network atmosphere (shown by treatments that use it): faint lanes between hubs */}
      <svg className="mn-network" viewBox="0 0 1000 320" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <defs>
          <linearGradient id="mn-net-g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1000" y2="0">
            <stop offset="0" stopColor="var(--lane-a)" />
            <stop offset="0.5" stopColor="var(--lane-b)" />
            <stop offset="1" stopColor="var(--lane-a)" />
          </linearGradient>
        </defs>
        {NETWORK.arcs.map((d) => <path key={d} d={d} stroke="url(#mn-net-g)" className="mn-arc" />)}
        {!reduce && NETWORK.arcs.map((d, i) => <path key={`c${d}`} d={d} pathLength={1} className="mn-comet" style={{ animationDelay: `${-i * 1.7}s`, animationDuration: `${6 + (i % 3) * 1.5}s` }} />)}
        {NETWORK.hubs.map(([x, y], i) => (
          <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
            {!reduce && <circle r="5" className="mn-nethalo mn-breathe" style={{ animationDelay: `${i * 0.5}s` }} />}
            <circle r="2.4" className="mn-netdot" />
          </g>
        ))}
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
            <linearGradient id="mn-lane" x1="0" x2="1">
              <stop offset="0" stopColor="var(--lane-a)" stopOpacity="0.35" />
              <stop offset="0.55" stopColor="var(--lane-a)" />
              <stop offset="1" stopColor="var(--lane-b)" />
            </linearGradient>
          </defs>
          <path d={PATH} fill="none" stroke="var(--hero-line)" strokeWidth="2" />
          <path d={PATH} fill="none" stroke="url(#mn-lane)" strokeWidth="9" strokeLinecap="round" pathLength={1} className="mn-draw mn-lane-glow" />
          <path d={PATH} fill="none" stroke="url(#mn-lane)" strokeWidth="2.5" strokeLinecap="round" pathLength={1} className="mn-draw mn-route" />
          {!reduce && <path d={PATH} fill="none" stroke="var(--lane-b)" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" className="mn-flow" />}
          {!reduce && [0, 3.4, 6.8].map((b) => <Parcel key={b} dur={10.2} begin={-b} />)}
          {stages.map((s, i) => {
            const on = hover === i;
            const isLive = s.key === liveKey && s.count > 0;
            return (
              <g key={s.key} transform={`translate(${XS[i]} ${Y})`} className="mn-node" style={{ animationDelay: `${180 + i * 90}ms` }}>
                <circle r="23" fill={`var(--node-${i + 1})`} opacity={on ? 0.24 : 0.1} style={{ transition: "opacity 200ms var(--ease-out)" }} />
                {isLive && !reduce && <circle r="14" fill={`var(--node-${i + 1})`} className="mn-breathe" />}
                <circle r={on ? 16 : 14} fill="var(--hero-2)" stroke={`var(--node-${i + 1})`} strokeWidth={on ? 2.5 : 2} className="mn-marker" style={{ transition: "r 160ms var(--ease-out), stroke-width 160ms" }} />
                {isValidElement(s.icon) && cloneElement(s.icon as React.ReactElement<{ size?: number; x?: number; y?: number; color?: string; strokeWidth?: number }>, { size: 14, x: -7, y: -7, color: `var(--node-${i + 1})`, strokeWidth: 2.25 })}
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
                <span className="wb-fig text-h3 font-semibold leading-none text-[var(--hero-text)] lg:text-h1"><Num id={`mn-${s.key}`} value={s.count} /></span>
                <span className="wb-num w-8 text-end text-meta text-[var(--hero-muted)] lg:w-auto">{share}%</span>
              </span>
              <span className="mt-1 hidden truncate text-meta text-[var(--hero-muted)] lg:block lg:text-center">{s.hint}</span>
            </>
          );
          const cls = "mn-station flex items-center gap-3 rounded-[var(--r-md)] px-3 py-2.5 lg:block lg:px-2 lg:py-2";
          return (
            <li key={s.key} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
              {s.href ? <Link href={s.href} className={cls} data-tone={STAGE_TONE[s.key]}>{body}</Link> : <div className={cls} data-tone={STAGE_TONE[s.key]}>{body}</div>}
            </li>
          );
        })}
      </ol>

      <div className="mn-hero-foot relative flex flex-wrap items-center gap-2 border-t border-[var(--hero-line)] px-5 py-3 sm:px-7">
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
            return e.href ? <Link key={e.label} href={e.href} className="mn-chip">{chip}</Link> : <span key={e.label} className="mn-chip">{chip}</span>;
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
        <path d="M10 60 C 80 10, 120 10, 190 45 S 300 75, 390 20" fill="none" stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" pathLength={1} className="mn-loading-lane" />
      </svg>
    </div>
  );
}

/**
 * Received vs delivered. Legend entries are buttons: hover or focus one to bring that
 * series forward and quiet the other. The crosshair tooltip shows both values and the
 * day's delivery ratio. Data animates smoothly when the period changes.
 */
export function VolumeLux({ data, height = 300, unit = "day" }: { data: { bucket: string; received: number; delivered: number }[]; height?: number; unit?: "day" | "week" | "month" }) {
  const mounted = useMounted();
  const reduce = useReducedMotion();
  const [focus, setFocus] = useState<"received" | "delivered" | null>(null);
  const totals = { received: data.reduce((a, d) => a + d.received, 0), delivered: data.reduce((a, d) => a + d.delivered, 0) };
  const dim = (k: "received" | "delivered") => (focus && focus !== k ? 0.18 : 1);
  const series = [
    { key: "delivered" as const, label: "Delivered", color: "var(--primary)" },
    { key: "received" as const, label: "Received", color: "var(--series-received, var(--chart-ink))" },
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
            className={cn("mn-legend", focus === s.key && "is-on", focus && focus !== s.key && "opacity-50")}
          >
            <span className="h-[3px] w-4 rounded-full" style={{ background: s.color }} aria-hidden />
            {s.label}
            <span className="wb-num font-semibold text-fg">{totals[s.key].toLocaleString()}</span>
          </button>
        ))}
      </div>
      <div className={cn("mn-chart mt-4", mounted && "mn-reveal")} style={{ height }}>
        {!mounted ? (
          <ChartLoading height={height} />
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 6, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="mn-area" x1="0" y1="0" x2="0" y2="1">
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
                    <div className="mn-tip">
                      <div className="mb-1.5 text-meta font-medium text-fg">{day(String(label), true)}</div>
                      {series.map((s) => (
                        <div key={s.key} className="flex items-center gap-2 py-px text-meta text-muted">
                          <span className="size-2 rounded-full" style={{ background: s.color }} />
                          {s.label}
                          <span className="wb-num ms-auto ps-6 font-semibold text-fg">{row[s.key]}</span>
                        </div>
                      ))}
                      <div className="mt-1.5 border-t border-border pt-1.5 text-cap text-subtle">{row.received ? `${Math.round((row.delivered / row.received) * 100)}% of the ${unit}'s intake delivered` : `No intake that ${unit}`}</div>
                    </div>
                  );
                }}
              />
              <Line type="monotone" dataKey="received" stroke="var(--series-received, var(--chart-ink))" strokeWidth={2} strokeOpacity={dim("received")} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)", fill: "var(--series-received, var(--chart-ink))", className: "mn-active-dot is-received" }} isAnimationActive={!reduce} animationDuration={700} animationEasing="ease-out" />
              <Area type="monotone" dataKey="delivered" stroke="var(--primary)" strokeWidth={2.25} strokeOpacity={dim("delivered")} fill="url(#mn-area)" fillOpacity={dim("delivered")} dot={false} activeDot={{ r: 5, strokeWidth: 3, stroke: "var(--surface)", fill: "var(--primary)", className: "mn-active-dot" }} isAnimationActive={!reduce} animationDuration={900} animationEasing="ease-out" />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

/* ───────── Figure-card instruments ───────── */

/** Smooth path through points (Catmull-Rom as cubic Béziers). */
function smooth(pts: [number, number][]) {
  let d = `M${pts[0]![0]} ${pts[0]![1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] ?? p2;
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)}, ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/**
 * A figure card's trend: a thin glowing line with a soft fill, drawn in once. Only when
 * the series has something in it, so a quiet period does not draw a fake flat line.
 */
export function Spark({ values, tone, label }: { values: number[]; tone: "blue" | "cyan" | "bad"; label: string }) {
  const raw = useId();
  const id = `spk${raw.replace(/[^a-zA-Z0-9]/g, "")}`;
  if (values.length < 2 || !values.some((v) => v > 0)) return null;
  const W = 200, H = 44, max = Math.max(...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, H - 4 - (v / max) * (H - 12)] as [number, number]);
  const line = smooth(pts);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={cn("mn-spark block h-11 w-full", `is-${tone}`)} role="img" aria-label={label}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.3" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${W} ${H} L0 ${H} Z`} fill={`url(#${id})`} className="mn-spark-area" />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" vectorEffect="non-scaling-stroke" pathLength={1} className="mn-draw mn-spark-line" />
    </svg>
  );
}

/** A 0–100 % meter: a lit fill over a ticked track (the tracking-progress look). */
export function Meter({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <div>
      <div className="mn-meter" role="img" aria-label={label}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <div className="wb-num mt-1.5 flex justify-between text-cap text-subtle"><span>0</span><span>100%</span></div>
    </div>
  );
}
