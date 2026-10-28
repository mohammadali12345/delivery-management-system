// Page-level building blocks: PageHeader, PageBody, PreviewBanner, PhaseBadge, EmptyState.
import { Construction, Inbox, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function PageBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[1440px] px-4 pb-16 pt-6 sm:px-6 lg:px-8", className)}>{children}</div>;
}

export function PageHeader({
  title,
  description,
  actions,
  meta,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-fg">{title}</h1>
          {meta}
        </div>
        {description && <p className="mt-1 max-w-2xl text-[13.5px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function PhaseBadge({ phase, label = "Planned" }: { phase: number; label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-border-strong px-2 py-0.5 text-[11px] font-medium text-muted">
      <Construction className="size-3" aria-hidden />
      {label} · Phase {phase}
    </span>
  );
}

/** Marks a screen or section whose workflow is not implemented yet. Never omitted on preview UI. */
export function PreviewBanner({ phase, children, className }: { phase: number; children: React.ReactNode; className?: string }) {
  return (
    <div
      role="note"
      className={cn(
        "mb-5 flex items-start gap-3 rounded-lg border border-dashed border-[color-mix(in_oklab,var(--warning)_45%,transparent)] bg-warning-soft/60 px-4 py-3 text-[13px] text-warning-fg",
        className,
      )}
    >
      <Construction className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <span className="font-semibold">Preview — workflow arrives in Phase {phase}. </span>
        <span className="text-fg/75">{children}</span>
      </div>
    </div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
  compact,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center", compact ? "px-4 py-8" : "px-6 py-14", className)}>
      <div className="relative mb-4">
        <div className="absolute inset-0 -m-3 rounded-full bg-[radial-gradient(closest-side,var(--primary-soft),transparent)]" />
        <div className="relative grid size-11 place-items-center rounded-xl border border-border bg-surface shadow-sm">
          <Icon className="size-5 text-muted" strokeWidth={1.8} aria-hidden />
        </div>
      </div>
      <h3 className="text-[14px] font-semibold text-fg">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function DemoDataBadge() {
  return (
    <span className="inline-flex items-center rounded-full bg-[repeating-linear-gradient(135deg,var(--warning-soft),var(--warning-soft)_6px,transparent_6px,transparent_10px)] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-warning-fg ring-1 ring-inset ring-warning/30">
      Demo data
    </span>
  );
}

export function DefinitionList({ items, className }: { items: { label: string; value: React.ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2", className)}>
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-[12px] text-muted">{i.label}</dt>
          <dd className="mt-0.5 truncate text-[13.5px] text-fg">{i.value ?? <span className="text-subtle">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
