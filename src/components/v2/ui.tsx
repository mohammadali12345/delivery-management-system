// Waybill server-safe building blocks. Styling only: data and permissions come
// from the caller. See docs/design/04-COMPONENTS.md for anatomy and states.
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "lucide-react";
import type { Currency } from "@/domain/money";
import { cn } from "@/lib/utils";
import { Spark } from "./charts";
import { moneyParts } from "./format";
import { Num } from "./motion";

/* ───────── Surfaces ───────── */

/** A card with an optional header. Title names the content; the description only explains a rule. */
export function Panel({ title, description, action, className, bodyClassName, children, id }: { title?: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string; bodyClassName?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("wb-card min-w-0", className)}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="text-ui font-semibold text-fg">{title}</h2>}
            {description && <p className="mt-0.5 text-meta text-muted">{description}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={cn("px-4 pb-4 pt-3 sm:px-5 sm:pb-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageTitle({ eyebrow, title, subtitle, actions }: { eyebrow?: React.ReactNode; title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 md:flex-row md:items-end md:justify-between md:gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-meta font-medium text-subtle">{eyebrow}</div>}
        <h1 className="wb-fig text-h2 font-semibold sm:text-h1">{title}</h1>
        {subtitle && <p className="mt-1 max-w-[64ch] text-body text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-6 sm:py-6 lg:px-10 lg:py-8", className)}>{children}</div>;
}

/* ───────── Numbers ───────── */

/** Change against the previous period, in words and colour (never colour alone). */
export function Delta({ current, previous, goodWhenUp = true, format = (n: number) => `${Math.abs(n).toFixed(0)}%`, against = "previous period" }: { current: number | null; previous: number | null; goodWhenUp?: boolean; format?: (n: number) => string; against?: string }) {
  if (current === null || previous === null || previous === 0) {
    return <span className="text-meta text-subtle">No earlier period to compare</span>;
  }
  const change = ((current - previous) / previous) * 100;
  const flat = Math.abs(change) < 0.5;
  const good = flat ? null : change > 0 === goodWhenUp;
  const Icon = flat ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1 text-meta">
      <span className={cn("wb-num inline-flex items-center gap-0.5 font-medium", good === null ? "text-muted" : good ? "text-success-fg" : "text-danger-fg")}>
        <Icon className="size-3.5" aria-hidden />
        {flat ? "No change" : `${change > 0 ? "+" : "−"}${format(change)}`}
      </span>
      <span className="whitespace-nowrap text-subtle">vs {against}</span>
    </span>
  );
}

export type Stat = { id: string; label: string; value?: number; display?: React.ReactNode; delta?: React.ReactNode; hint?: React.ReactNode; href?: string; spark?: number[]; sparkColor?: string; tone?: "warn" | "bad" };

/** A strip of figures in one card, split by hairlines. Label, figure, then the change or a note. */
export function StatStrip({ stats, className, size = "lg" }: { stats: Stat[]; className?: string; size?: "md" | "lg" }) {
  const cols = stats.length >= 6 ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6" : stats.length === 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2 xl:grid-cols-4";
  return (
    <section className={cn("wb-card overflow-hidden", className)}>
      <dl className={cn("grid gap-px bg-[var(--border)]", cols)}>
        {stats.map((s) => {
          const showSpark = s.spark && s.spark.filter((v) => v > 0).length >= 2;
          const body = (
            <>
              <dt className="text-meta font-medium text-muted">{s.label}</dt>
              <dd className="mt-2 flex items-end justify-between gap-3">
                <span className={cn("wb-fig font-semibold leading-none", size === "lg" ? "text-h2 xl:text-h1" : "text-h2", s.tone === "warn" && "text-warning-fg", s.tone === "bad" && "text-danger-fg")}>
                  {s.display ?? <Num id={s.id} value={s.value ?? 0} />}
                </span>
                {showSpark && <span className="hidden sm:block"><Spark values={s.spark!} color={s.sparkColor} /></span>}
              </dd>
              {(s.delta || s.hint) && (
                <dd className="mt-2 flex min-h-[18px] flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-muted">
                  {s.delta}
                  {s.hint && <span className="text-subtle">{s.hint}</span>}
                </dd>
              )}
            </>
          );
          const cell = "block min-w-0 bg-[var(--surface)] px-4 py-3.5 sm:px-5 sm:py-4";
          return s.href ? (
            <Link key={s.id} href={s.href} className={cn(cell, "transition-colors duration-100 hover:bg-[var(--surface-2)]")}>{body}</Link>
          ) : (
            <div key={s.id} className={cell}>{body}</div>
          );
        })}
      </dl>
    </section>
  );
}

/** Money with a typographic currency identity: "USD 5.00". USD and LBP are never combined. */
export function Money({ amount, currency, className, size = "md" }: { amount: string | number | { toString(): string }; currency: Currency; className?: string; size?: "sm" | "md" | "lg" }) {
  const { negative, figure } = moneyParts(amount, currency);
  return (
    <span data-currency={currency} className={cn("inline-flex items-baseline gap-1 whitespace-nowrap", negative && "text-danger-fg", className)}>
      <span className={cn("mn-cur wb-code font-medium text-subtle", size === "lg" ? "text-ui" : "text-cap")}>{currency}</span>
      <span className={cn("wb-num", size === "lg" ? "wb-fig text-h2 font-semibold" : size === "sm" ? "text-body font-medium" : "text-ui font-semibold")}>
        {negative && "−"}
        {figure}
      </span>
    </span>
  );
}

/* ───────── State ───────── */

export type Tone = "neutral" | "accent" | "good" | "warn" | "bad" | "info";
const STAMP: Record<Tone, string> = {
  neutral: "bg-neutral-soft text-neutral-fg",
  accent: "bg-primary-soft text-primary-soft-fg",
  good: "bg-success-soft text-success-fg",
  warn: "bg-warning-soft text-warning-fg",
  bad: "bg-danger-soft text-danger-fg",
  info: "bg-info-soft text-info-fg",
};

/** A state label, set like a rubber stamp on the waybill. Always icon + text. */
export function Stamp({ tone = "neutral", icon: Icon, children, animate, className }: { tone?: Tone; icon?: LucideIcon; children: React.ReactNode; animate?: boolean; className?: string }) {
  return (
    <span className={cn("wb-stamp", STAMP[tone], animate && "wb-stamp-in", className)}>
      {Icon && <Icon className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden />}
      {children}
    </span>
  );
}

export const TONE_FROM_V1: Record<string, Tone> = { neutral: "neutral", primary: "accent", success: "good", warning: "warn", danger: "bad", info: "info" };

/** Status dot for list rows: colour + the label beside it, never colour alone. */
export function Dot({ tone }: { tone: "good" | "warn" | "bad" | "neutral" | "accent" }) {
  const c = { good: "var(--status-good)", warn: "var(--status-warning)", bad: "var(--status-critical)", neutral: "var(--text-subtle)", accent: "var(--primary)" }[tone];
  return <span className="inline-block size-2 shrink-0 rounded-full" style={{ background: c }} aria-hidden />;
}

/* ───────── The route (signature) ───────── */

export type Stage = { key: string; label: string; count: number; hint: string; href?: string; icon: LucideIcon };

/** Where every package is right now: five stations along one route. Rows on phones, a route on desktop. */
export function RoutePipeline({ stages, exceptions }: { stages: Stage[]; exceptions: { label: string; count: number; href?: string; tone: "danger" | "warning" }[] }) {
  const total = stages.reduce((a, s) => a + s.count, 0);
  const live = exceptions.filter((e) => e.count > 0);
  return (
    <section className="wb-card wb-raised overflow-hidden" aria-label="Shipment pipeline">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-4 sm:px-6 sm:pt-5">
        <h2 className="text-lead font-semibold">Where every package is</h2>
        <p className="text-meta text-subtle">
          <span className="wb-num font-semibold text-fg">{total.toLocaleString()}</span> in the network<span className="hidden sm:inline"> · counted from physical custody, each package once</span>
        </p>
      </header>

      <ol className="relative mt-2 px-2 pb-2 sm:px-3 lg:mt-5 lg:grid lg:grid-cols-5 lg:px-6 lg:pb-5">
        {/* the route line: vertical on phones and tablets, horizontal on desktop */}
        <span className="pointer-events-none absolute bottom-6 start-[calc(0.5rem+15px)] top-6 w-[2px] rounded-full bg-[var(--border)] sm:start-[calc(0.75rem+15px)] lg:hidden" aria-hidden />
        <span className="wb-draw pointer-events-none absolute start-[calc(1.5rem+7px)] end-[calc(20%+0.9rem-7px)] top-[6px] z-[1] hidden h-[3px] rounded-full lg:block" style={{ background: "linear-gradient(90deg, var(--stage-1), var(--stage-2), var(--stage-3), var(--stage-4), var(--stage-5))" }} aria-hidden />
        {stages.map((s, i) => {
          const share = total ? Math.round((s.count / total) * 100) : 0;
          const inner = (
            <>
              <span className="relative z-10 block size-[15px] shrink-0 rounded-full ring-4 ring-[var(--surface)]" style={{ background: `var(--stage-${i + 1})` }} aria-hidden />
              <div className="flex min-w-0 flex-1 items-center gap-1.5 text-body font-medium text-muted lg:mt-3 lg:text-meta">
                <s.icon className="size-3.5 shrink-0 text-subtle" aria-hidden />
                <span className="truncate">{s.label}</span>
              </div>
              <div className="flex shrink-0 items-baseline gap-2 lg:mt-1.5">
                <span className="wb-fig text-h3 font-semibold leading-none lg:text-h1"><Num id={`pipe-${s.key}`} value={s.count} /></span>
                <span className="wb-num w-8 text-end text-meta text-subtle lg:w-auto lg:text-start">{share}%</span>
              </div>
              <div className="mt-1.5 hidden truncate text-meta text-subtle lg:block">{s.hint}</div>
            </>
          );
          const cls = "group flex items-center gap-3 rounded-[var(--r-md)] px-2 py-2.5 sm:px-3 lg:-m-2 lg:block lg:p-2";
          return (
            <li key={s.key} className="relative min-w-0 lg:pe-4">
              {s.href ? <Link href={s.href} className={cn(cls, "transition-colors hover:bg-surface-2")}>{inner}</Link> : <div className={cls}>{inner}</div>}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface-2/70 px-4 py-3 sm:px-6">
        <span className="me-1 text-meta font-medium text-muted">Needs a decision</span>
        {live.length === 0 ? (
          <span className="text-meta text-success-fg">Nothing waiting</span>
        ) : (
          live.map((e) => {
            const chip = (
              <>
                <span className={cn("size-1.5 rounded-full", e.tone === "danger" ? "bg-[var(--status-critical)]" : "bg-[var(--status-warning)]")} aria-hidden />
                {e.label}
                <span className="wb-num font-semibold text-fg">{e.count}</span>
              </>
            );
            const cls = "inline-flex h-7 items-center gap-1.5 rounded-[var(--r-md)] border border-border bg-surface px-2.5 text-meta text-muted shadow-[var(--highlight)]";
            return e.href ? (
              <Link key={e.label} href={e.href} className={cn(cls, "transition-colors hover:border-border-strong hover:text-fg")}>{chip}</Link>
            ) : (
              <span key={e.label} className={cls}>{chip}</span>
            );
          })
        )}
      </div>
    </section>
  );
}

/** One horizontal 100% bar plus a legend table with counts and shares. */
export function SegmentBar({ items }: { items: { key: string; label: string; count: number; color: string; href?: string }[] }) {
  const total = items.reduce((a, i) => a + i.count, 0);
  if (total === 0) return <p className="py-8 text-center text-body text-subtle">No shipments yet</p>;
  return (
    <div>
      <div className="wb-segbar flex h-2.5 gap-[2px] overflow-hidden rounded-[var(--r-xs)]" role="img" aria-label={items.map((i) => `${i.label} ${i.count}`).join(", ")}>
        {items.filter((i) => i.count > 0).map((i) => (
          <span key={i.key} className="h-full" style={{ width: `${(i.count / total) * 100}%`, background: i.color }} title={`${i.label}: ${i.count.toLocaleString()} (${((i.count / total) * 100).toFixed(1)}%)`} />
        ))}
      </div>
      <table className="mt-3 w-full text-body">
        <tbody>
          {items.map((i) => (
            <tr key={i.key} className="border-t border-border first:border-t-0">
              <td className="py-2">
                <span className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: i.color }} aria-hidden />
                  {i.href ? <Link href={i.href} className="hover:text-primary">{i.label}</Link> : i.label}
                </span>
              </td>
              <td className="wb-num py-2 text-end font-medium">{i.count.toLocaleString()}</td>
              <td className="wb-num w-12 py-2 text-end text-subtle">{((i.count / total) * 100).toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Empty or not-yet-available content, with the next step when there is one. */
export function Empty({ icon: Icon, title, children }: { icon?: LucideIcon; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {Icon && <span className="mb-3 grid size-10 place-items-center rounded-full border border-dashed border-border-strong text-subtle"><Icon className="size-4" aria-hidden /></span>}
      <p className="text-body font-medium">{title}</p>
      {children && <div className="mt-1 max-w-[42ch] text-meta text-muted">{children}</div>}
    </div>
  );
}

/* ───────── Loading ───────── */

/** A placeholder block in the shape of the content that is coming. */
export function Skeleton({ className }: { className?: string }) {
  return <span className={cn("skeleton block", className)} aria-hidden />;
}

export function PanelSkeleton({ rows = 4, className, chart }: { rows?: number; className?: string; chart?: boolean }) {
  return (
    <div className={cn("wb-card p-4 sm:p-5", className)}>
      <Skeleton className="h-4 w-40" />
      <Skeleton className="mt-2 h-3 w-64 max-w-full" />
      {chart ? (
        <Skeleton className="mt-5 h-[200px] w-full sm:h-[260px]" />
      ) : (
        <div className="mt-5 space-y-3">
          {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-4" />)}
        </div>
      )}
    </div>
  );
}

export function StatsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="wb-card overflow-hidden">
      <div className={cn("grid gap-px bg-[var(--border)]", count >= 6 ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6" : "grid-cols-2 xl:grid-cols-4")}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="bg-[var(--surface)] px-4 py-4 sm:px-5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-7 w-16" />
            <Skeleton className="mt-3 h-3 w-28" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TitleSkeleton({ actions = 1 }: { actions?: number }) {
  return (
    <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div>
        <Skeleton className="h-3 w-28" />
        <Skeleton className="mt-2 h-8 w-48" />
        <Skeleton className="mt-2 h-3 w-80 max-w-full" />
      </div>
      <div className="flex gap-2">{Array.from({ length: actions }, (_, i) => <Skeleton key={i} className="h-8 w-28 rounded-[var(--r-md)]" />)}</div>
    </div>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="wb-card overflow-hidden">
      <div className="flex gap-6 border-b border-border bg-surface-2 px-4 py-3">
        {["w-16", "w-24", "w-20", "w-28", "w-16"].map((w, i) => <Skeleton key={i} className={cn("h-3", w)} />)}
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-6 border-b border-border px-4 py-3.5 last:border-0">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="hidden h-4 w-32 md:block" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}
