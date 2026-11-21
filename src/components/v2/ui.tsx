// Waybill server-safe building blocks. Styling only: data and permissions come
// from the caller. See docs/design/04-COMPONENTS.md for anatomy and states.
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Minus, type LucideIcon } from "lucide-react";
import { formatMoney, type Currency } from "@/domain/money";
import { cn } from "@/lib/utils";
import { Spark } from "./charts";
import { Num } from "./motion";

/* ───────── Surfaces ───────── */

export function Panel({ title, eyebrow, description, action, className, bodyClassName, children, id }: { title?: React.ReactNode; eyebrow?: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string; bodyClassName?: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("wb-card min-w-0", className)}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-4 sm:px-5">
          <div className="min-w-0">
            {eyebrow && <div className="wb-eyebrow mb-1">{eyebrow}</div>}
            {title && <h2 className="text-ui font-semibold tracking-[-0.01em]">{title}</h2>}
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
    <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="wb-eyebrow mb-1.5">{eyebrow}</div>}
        <h1 className="text-h2 font-semibold tracking-[-0.025em] sm:text-h1 sm:tracking-[-0.03em]">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-[70ch] text-body text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-10 lg:py-8", className)}>{children}</div>;
}

/* ───────── Numbers ───────── */

export function Delta({ current, previous, goodWhenUp = true, format = (n: number) => `${Math.abs(n).toFixed(0)}%` }: { current: number | null; previous: number | null; goodWhenUp?: boolean; format?: (n: number) => string }) {
  if (current === null || previous === null || previous === 0) {
    return <span className="text-meta text-subtle">No earlier period to compare</span>;
  }
  const change = ((current - previous) / previous) * 100;
  const flat = Math.abs(change) < 0.5;
  const good = flat ? null : change > 0 === goodWhenUp;
  const Icon = flat ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1.5 text-meta">
      <span className={cn("inline-flex h-5 items-center gap-0.5 rounded-[var(--r-xs)] px-1 font-semibold", good === null ? "bg-surface-3 text-muted" : good ? "bg-success-soft text-success-fg" : "bg-danger-soft text-danger-fg")}>
        <Icon className="size-3.5" aria-hidden />
        {flat ? "0%" : format(change)}
      </span>
      <span className="text-subtle">vs previous</span>
    </span>
  );
}

export function MetricTile({ id, label, value, display, hint, delta, spark, sparkColor, href }: { id: string; label: string; value?: number; display?: React.ReactNode; hint?: React.ReactNode; delta?: React.ReactNode; spark?: number[]; sparkColor?: string; href?: string }) {
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="wb-eyebrow">{label}</span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="text-h1 font-semibold leading-none tracking-[-0.035em]">{display ?? <Num id={id} value={value ?? 0} />}</div>
        {spark && <Spark values={spark} color={sparkColor} />}
      </div>
      <div className="mt-3 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted">
        {delta}
        {hint && <span>{hint}</span>}
      </div>
    </>
  );
  return href ? (
    <Link href={href} className="wb-card wb-interactive block min-w-0 px-4 py-4 sm:px-5">{body}</Link>
  ) : (
    <div className="wb-card min-w-0 px-4 py-4 sm:px-5">{body}</div>
  );
}

/** Money with a typographic currency identity. USD and LBP are never combined. */
export function Money({ amount, currency, className, size = "md" }: { amount: string | number | { toString(): string }; currency: Currency; className?: string; size?: "sm" | "md" | "lg" }) {
  const text = formatMoney(amount.toString(), currency);
  const negative = text.startsWith("−");
  const core = text.replace("−", "").replace("$", "").replace(" LBP", "");
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 whitespace-nowrap", negative && "text-danger-fg", className)}>
      <span className={cn("wb-code rounded-[3px] border border-border px-1 font-medium text-subtle", size === "lg" ? "text-meta leading-[18px]" : "text-[10px] leading-[14px]")}>{currency}</span>
      <span className={cn("wb-num font-semibold", size === "lg" ? "text-h2" : size === "sm" ? "text-body" : "text-ui")}>
        {negative && "−"}
        {core}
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

/* ───────── The route (signature) ───────── */

export type Stage = { key: string; label: string; count: number; hint: string; href?: string; icon: LucideIcon };

/** Where every package is right now: five stations along one route. */
export function RoutePipeline({ stages, exceptions }: { stages: Stage[]; exceptions: { label: string; count: number; href?: string; tone: "danger" | "warning" }[] }) {
  const total = stages.reduce((a, s) => a + s.count, 0);
  const live = exceptions.filter((e) => e.count > 0);
  return (
    <section className="wb-card wb-raised overflow-hidden" aria-label="Shipment pipeline">
      <header className="flex flex-wrap items-end justify-between gap-2 px-4 pt-5 sm:px-6">
        <div>
          <div className="wb-eyebrow mb-1">Right now</div>
          <h2 className="text-lead font-semibold tracking-[-0.015em]">Where every package is</h2>
        </div>
        <p className="text-meta text-subtle">
          <span className="wb-num font-semibold text-fg">{total.toLocaleString()}</span> in the network · counted from physical custody, each package once
        </p>
      </header>

      <ol className="relative mt-5 grid grid-cols-2 gap-x-4 gap-y-6 px-4 pb-5 sm:grid-cols-3 sm:px-6 lg:grid-cols-5 lg:gap-0">
        {/* the route line, behind the stations (desktop) */}
        <span className="wb-draw pointer-events-none absolute start-[calc(1.5rem+7px)] end-[calc(20%+0.9rem-7px)] top-[6px] z-[1] hidden h-[3px] rounded-full lg:block" style={{ background: "linear-gradient(90deg, var(--stage-1), var(--stage-2), var(--stage-3), var(--stage-4), var(--stage-5))" }} aria-hidden />
        {stages.map((s, i) => {
          const share = total ? Math.round((s.count / total) * 100) : 0;
          const inner = (
            <>
              <span className="relative z-10 block size-[15px] rounded-full ring-4 ring-[var(--surface)]" style={{ background: `var(--stage-${i + 1})` }} aria-hidden />
              <div className="mt-3 flex items-center gap-1.5 text-meta font-medium text-muted">
                <s.icon className="size-3.5 text-subtle" aria-hidden />
                {s.label}
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-h1 font-semibold leading-none tracking-[-0.04em]"><Num id={`pipe-${s.key}`} value={s.count} /></span>
                <span className="wb-num text-meta text-subtle">{share}%</span>
              </div>
              <div className="mt-1.5 truncate text-meta text-subtle">{s.hint}</div>
            </>
          );
          return (
            <li key={s.key} className="min-w-0 lg:pe-4">
              {s.href ? (
                <Link href={s.href} className="group -m-2 block rounded-[var(--r-md)] p-2 transition-colors hover:bg-surface-2">{inner}</Link>
              ) : (
                <div>{inner}</div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface-2/70 px-4 py-3 sm:px-6">
        <span className="wb-eyebrow me-1">Needs a decision</span>
        {live.length === 0 ? (
          <span className="text-meta text-success-fg">Nothing waiting: no exceptions</span>
        ) : (
          live.map((e) => {
            const chip = (
              <>
                <span className={cn("size-1.5 rounded-full", e.tone === "danger" ? "bg-[var(--status-critical)]" : "bg-[var(--status-warning)]")} aria-hidden />
                {e.label}
                <span className="wb-num font-semibold text-fg">{e.count}</span>
              </>
            );
            const cls = "inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 text-meta text-muted shadow-[var(--highlight)]";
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
  if (total === 0) return <p className="py-8 text-center text-body text-subtle">No shipments yet.</p>;
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-[var(--r-xs)]" role="img" aria-label={items.map((i) => `${i.label} ${i.count}`).join(", ")}>
        {items.filter((i) => i.count > 0).map((i) => (
          <span key={i.key} className="h-full" style={{ width: `${(i.count / total) * 100}%`, background: i.color }} title={`${i.label}: ${i.count.toLocaleString()} (${((i.count / total) * 100).toFixed(1)}%)`} />
        ))}
      </div>
      <table className="mt-4 w-full text-body">
        <tbody>
          {items.map((i) => (
            <tr key={i.key} className="border-t border-border first:border-t-0">
              <td className="py-2">
                <span className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: i.color }} aria-hidden />
                  {i.href ? <Link href={i.href} className="hover:text-primary">{i.label}</Link> : i.label}
                </span>
              </td>
              <td className="wb-num py-2 text-end font-semibold">{i.count.toLocaleString()}</td>
              <td className="wb-num w-14 py-2 text-end text-subtle">{((i.count / total) * 100).toFixed(0)}%</td>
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
