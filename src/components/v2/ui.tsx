// v2 server-safe building blocks: panels, metric tiles, pipeline strip, segmented
// status bar, segmented link controls. Styling only — data comes from the caller.
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, ChevronRight, Minus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spark } from "./charts";

export function Panel({ title, description, action, className, bodyClassName, children }: { title?: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string; bodyClassName?: string; children: React.ReactNode }) {
  return (
    <section className={cn("min-w-0 rounded-[10px] border border-border bg-surface", className)}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-4 pt-3.5 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="text-[13.5px] font-semibold tracking-[-0.005em]">{title}</h2>}
            {description && <p className="mt-0.5 text-[12px] text-muted">{description}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={cn("px-4 pb-4 pt-3 sm:px-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageTitle({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] sm:text-[24px]">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Link-based segmented control (server-rendered; keeps other search params). */
export function Segmented({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className="inline-flex rounded-md border border-border bg-surface-2 p-0.5">
      {items.map((i) => (
        <Link key={i.href} href={i.href} scroll={false} aria-current={i.active ? "true" : undefined} className={cn("inline-flex h-7 items-center rounded px-2.5 text-[12px] font-medium transition-colors", i.active ? "bg-surface text-fg shadow-xs" : "text-muted hover:text-fg")}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export function Delta({ current, previous, goodWhenUp = true, format = (n: number) => `${Math.abs(n).toFixed(0)}%` }: { current: number | null; previous: number | null; goodWhenUp?: boolean; format?: (n: number) => string }) {
  if (current === null || previous === null || previous === 0) {
    return <span className="text-[11.5px] text-subtle">no earlier data</span>;
  }
  const change = ((current - previous) / previous) * 100;
  const flat = Math.abs(change) < 0.5;
  const good = flat ? null : change > 0 === goodWhenUp;
  const Icon = flat ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-[11.5px] font-medium", good === null ? "text-muted" : good ? "text-success-fg" : "text-danger-fg")}>
      <Icon className="size-3.5" aria-hidden />
      {flat ? "no change" : format(change)}
      <span className="ms-1 font-normal text-subtle">vs previous</span>
    </span>
  );
}

export function MetricTile({ label, value, hint, delta, spark, sparkColor, href }: { label: string; value: React.ReactNode; hint?: React.ReactNode; delta?: React.ReactNode; spark?: number[]; sparkColor?: string; href?: string }) {
  const body = (
    <>
      <div className="overline">{label}</div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="tabular text-[26px] font-semibold leading-none tracking-[-0.025em]">{value}</div>
        {spark && <Spark values={spark} color={sparkColor} />}
      </div>
      <div className="mt-2 flex min-h-[18px] flex-wrap items-center gap-x-2 text-[12px] text-muted">
        {delta}
        {hint && <span>{hint}</span>}
      </div>
    </>
  );
  const cls = "block min-w-0 rounded-[10px] border border-border bg-surface px-4 py-3.5";
  return href ? <Link href={href} className={cn(cls, "transition-colors hover:border-border-strong")}>{body}</Link> : <div className={cls}>{body}</div>;
}

export type Stage = { key: string; label: string; count: number; hint: string; href?: string; icon: LucideIcon };

/** Where every package is right now, left to right through the delivery chain. */
export function Pipeline({ stages, exceptions }: { stages: Stage[]; exceptions: { label: string; count: number; href?: string; tone: "danger" | "warning" }[] }) {
  const total = stages.reduce((a, s) => a + s.count, 0) || 1;
  const live = exceptions.filter((e) => e.count > 0);
  return (
    <section className="rounded-[10px] border border-border bg-surface" aria-label="Shipment pipeline">
      <div className="flex items-center justify-between px-4 pt-3.5 sm:px-5">
        <h2 className="text-[13.5px] font-semibold">Shipment pipeline <span className="font-normal text-muted">· right now</span></h2>
        <span className="hidden text-[12px] text-subtle sm:inline">Counted from physical custody — each package appears once</span>
      </div>
      <ol className="grid grid-cols-2 gap-px px-4 pb-3 pt-3 sm:grid-cols-3 sm:px-5 lg:grid-cols-5">
        {stages.map((s, i) => {
          const inner = (
            <>
              <div className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
                <s.icon className="size-3.5" style={{ color: `var(--stage-${i + 1})` }} aria-hidden />
                {s.label}
              </div>
              <div className="tabular mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.03em]">{s.count.toLocaleString()}</div>
              <div className="mt-1.5 truncate text-[11.5px] text-subtle">{s.hint}</div>
            </>
          );
          return (
            <li key={s.key} className="relative min-w-0">
              {s.href ? <Link href={s.href} className="block rounded-md px-2 py-2 transition-colors hover:bg-surface-2">{inner}</Link> : <div className="px-2 py-2">{inner}</div>}
              {i < stages.length - 1 && <ChevronRight className="absolute end-0 top-3 hidden size-4 text-border-strong lg:block rtl-flip" aria-hidden />}
            </li>
          );
        })}
      </ol>
      {/* Proportion track: same order and colours as the stages above. */}
      <div className="mx-4 flex h-1.5 gap-[2px] overflow-hidden rounded-full sm:mx-5" aria-hidden>
        {stages.map((s, i) => (s.count > 0 ? <span key={s.key} className="h-full first:rounded-s-full last:rounded-e-full" style={{ width: `${(s.count / total) * 100}%`, background: `var(--stage-${i + 1})` }} /> : null))}
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5">
        <span className="overline me-1">Exceptions</span>
        {live.length === 0 ? (
          <span className="text-[12px] text-success-fg">None — nothing needs a decision</span>
        ) : (
          live.map((e) => {
            const chip = (
              <>
                <span className={cn("size-1.5 rounded-full", e.tone === "danger" ? "bg-danger" : "bg-warning")} aria-hidden />
                {e.label}
                <span className="tabular font-semibold text-fg">{e.count}</span>
              </>
            );
            const cls = "inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 text-[12px] text-muted";
            return e.href ? <Link key={e.label} href={e.href} className={cn(cls, "transition-colors hover:border-border-strong hover:text-fg")}>{chip}</Link> : <span key={e.label} className={cls}>{chip}</span>;
          })
        )}
      </div>
    </section>
  );
}

/** One horizontal 100% bar plus a legend table with counts and shares. */
export function SegmentBar({ items }: { items: { key: string; label: string; count: number; color: string; href?: string }[] }) {
  const total = items.reduce((a, i) => a + i.count, 0);
  if (total === 0) return <p className="py-8 text-center text-[12.5px] text-subtle">No shipments yet.</p>;
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-[4px]" role="img" aria-label={items.map((i) => `${i.label} ${i.count}`).join(", ")}>
        {items.filter((i) => i.count > 0).map((i) => (
          <span key={i.key} className="h-full" style={{ width: `${(i.count / total) * 100}%`, background: i.color }} title={`${i.label}: ${i.count.toLocaleString()} (${((i.count / total) * 100).toFixed(1)}%)`} />
        ))}
      </div>
      <table className="mt-4 w-full text-[12.5px]">
        <tbody>
          {items.map((i) => (
            <tr key={i.key} className="border-t border-border first:border-t-0">
              <td className="py-1.5">
                <span className="flex items-center gap-2">
                  <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: i.color }} aria-hidden />
                  {i.href ? <Link href={i.href} className="hover:text-primary">{i.label}</Link> : i.label}
                </span>
              </td>
              <td className="tabular py-1.5 text-end font-medium">{i.count.toLocaleString()}</td>
              <td className="tabular w-14 py-1.5 text-end text-subtle">{((i.count / total) * 100).toFixed(0)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
