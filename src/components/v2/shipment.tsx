// Waybill shipment components: the route in miniature (table rows), the order's
// journey (detail page), a vertical route timeline and people. Server-safe.
import { CircleAlert, CircleHelp, Undo2 } from "lucide-react";
import type { Custody, OrderStatus, ReturnStage } from "@/generated/prisma/enums";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import { cn, formatDateTime, formatRelative, initials } from "@/lib/utils";

const STEPS = ["Registered", "Picked up", "Warehouse", "Out", "Delivered"] as const;

export function stepOf(status: OrderStatus): number {
  switch (status) {
    case "PENDING_VALIDATION":
    case "REGISTERED":
      return 0;
    case "PICKED_UP":
      return 1;
    case "IN_WAREHOUSE":
      return 2;
    case "OUT_FOR_DELIVERY":
    case "ATTEMPTED":
    case "POSTPONED":
      return 3;
    case "DELIVERED":
      return 4;
    default:
      return -1;
  }
}

export const RETURN_LABEL: Partial<Record<ReturnStage, string>> = {
  RETURN_PENDING: "Return pending",
  RETURNING_TO_WAREHOUSE: "Returning",
  RECEIVED_AT_WAREHOUSE: "Return at warehouse",
  READY_FOR_MERCHANT: "Ready for merchant",
  RETURNED_TO_MERCHANT: "Returned to merchant",
  CLOSED: "Return closed",
};

/** Five stations on a route + status text. Cancelled shows the return stage; missing / lost in red. */
export function StageTrack({ status, custody, returnStage, attempts }: { status: OrderStatus; custody: Custody; returnStage: ReturnStage; attempts?: number }) {
  const step = stepOf(status);
  const exception = custody === "MISSING" || custody === "LOST";
  const cancelled = status === "CANCELLED";
  const delivered = status === "DELIVERED";
  const label = exception
    ? custody === "LOST" ? "Lost" : `Missing · was ${ORDER_STATUS_LABEL[status].toLowerCase()}`
    : cancelled ? RETURN_LABEL[returnStage] ?? "Cancelled"
    : status === "ATTEMPTED" ? `Attempted${attempts ? ` ×${attempts}` : ""}`
    : ORDER_STATUS_LABEL[status];
  const Icon = exception ? CircleHelp : cancelled ? Undo2 : status === "ATTEMPTED" || status === "POSTPONED" ? CircleAlert : null;
  const reached = (i: number) => (cancelled ? i === 0 : i <= Math.max(step, 0));
  const dot = (i: number) =>
    exception && i === Math.max(step, 0) ? "bg-[var(--status-critical)] border-transparent"
    : cancelled && i === 0 ? "bg-[var(--status-serious)] border-transparent"
    : delivered && i === 4 ? "bg-[var(--status-good)] border-transparent"
    : !cancelled && i === step ? "bg-primary border-transparent ring-[3px] ring-[var(--primary-soft)]"
    : reached(i) ? "bg-[var(--stage-4)] border-transparent"
    : "bg-surface border-[var(--border-strong)]";
  return (
    <div className="min-w-[148px]">
      <div className="flex items-center" aria-hidden>
        {STEPS.map((s, i) => (
          <span key={s} className={cn("flex items-center", i < STEPS.length - 1 && "flex-1")}>
            <span className={cn("size-[7px] shrink-0 rounded-full border", dot(i))} />
            {i < STEPS.length - 1 && <span className={cn("mx-[2px] h-[2px] flex-1 rounded-full", !cancelled && !exception && i < step ? "bg-[var(--stage-4)]" : exception && i < step ? "bg-[var(--status-critical)]/50" : "bg-[var(--border)]")} />}
          </span>
        ))}
      </div>
      <div className={cn("mt-1.5 flex items-center gap-1 text-meta font-medium", exception ? "text-danger-fg" : cancelled ? "text-warning-fg" : delivered ? "text-success-fg" : "text-fg")}>
        {Icon && <Icon className="size-3.5 shrink-0" aria-hidden />}
        <span className="truncate">{label}</span>
      </div>
    </div>
  );
}

export function PersonChip({ name, role, size = "sm" }: { name: string | null | undefined; role?: string; size?: "sm" | "md" }) {
  if (!name) return <span className="text-subtle">—</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className={cn("grid shrink-0 place-items-center rounded-full border border-border bg-surface-3 font-semibold text-muted", size === "md" ? "size-8 text-meta" : "size-6 text-[10px]")}>{initials(name)}</span>
      <span className="min-w-0">
        <span className="block truncate">{name}</span>
        {role && <span className="block truncate text-cap text-subtle">{role}</span>}
      </span>
    </span>
  );
}

export type JourneyStop = { key: string; label: string; at: Date | null; note?: React.ReactNode };

/** The order's journey: the five stations with when each was reached. */
export function Journey({ stops, current, state }: { stops: JourneyStop[]; current: number; state: "normal" | "exception" | "returned" | "delivered" }) {
  return (
    <ol className="grid grid-cols-1 gap-0 lg:grid-cols-5">
      {stops.map((s, i) => {
        const done = i < current || (i === current && state === "delivered");
        const here = i === current;
        const next = i < stops.length - 1;
        const segDone = i < current;
        const dot = here
          ? state === "exception" ? "bg-[var(--status-critical)] ring-[var(--danger-soft)]"
          : state === "returned" ? "bg-[var(--status-serious)] ring-[var(--warning-soft)]"
          : state === "delivered" ? "bg-[var(--status-good)] ring-[var(--success-soft)]"
          : "bg-primary ring-[var(--primary-soft)]"
          : done ? "bg-[var(--stage-4)] ring-transparent" : "bg-surface border border-[var(--border-strong)] ring-transparent";
        return (
          <li key={s.key} className="relative flex gap-3 pb-5 last:pb-0 lg:block lg:pb-0 lg:pe-4">
            {next && (
              <>
                <span className={cn("wb-draw absolute start-[18px] end-0 top-[8px] hidden h-[2px] rounded-full lg:block", segDone ? "bg-[var(--stage-4)]" : "bg-[repeating-linear-gradient(90deg,var(--border-strong)_0_4px,transparent_4px_8px)]")} aria-hidden />
                <span className={cn("absolute bottom-0 start-[7px] top-[20px] w-[2px] rounded-full lg:hidden", segDone ? "bg-[var(--stage-4)]" : "bg-[var(--border)]")} aria-hidden />
              </>
            )}
            <span className={cn("relative z-[1] mt-0.5 block size-4 shrink-0 rounded-full ring-4 lg:mt-0", dot)} aria-hidden />
            <div className="min-w-0 lg:mt-3">
              <div className={cn("text-body font-semibold", !done && !here && "text-subtle")}>{s.label}</div>
              <div className="wb-num mt-0.5 text-meta text-muted">
                {s.at ? <time dateTime={s.at.toISOString()} title={formatDateTime(s.at)}>{formatDateTime(s.at)}</time> : <span className="text-subtle">{here ? "In progress" : "Not yet"}</span>}
              </div>
              {s.note && <div className="mt-1 text-meta text-muted">{s.note}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export type RouteEvent = { id: string; at: Date; title: React.ReactNode; detail?: React.ReactNode; actor?: string | null; tone?: "accent" | "good" | "warn" | "bad" | "neutral" };
const EVENT_DOT = { accent: "bg-primary", good: "bg-[var(--status-good)]", warn: "bg-[var(--status-warning)]", bad: "bg-[var(--status-critical)]", neutral: "bg-[var(--text-subtle)]" };

/** Vertical route: newest first, one station per recorded event. */
export function RouteTimeline({ events, empty = "Nothing recorded yet." }: { events: RouteEvent[]; empty?: string }) {
  if (events.length === 0) return <p className="py-6 text-center text-meta text-subtle">{empty}</p>;
  return (
    <ol className="relative">
      <span className="absolute bottom-2 start-[5px] top-2 w-px bg-[var(--border-strong)]" aria-hidden />
      {events.map((e, i) => (
        <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
          <span className={cn("relative z-[1] mt-[5px] size-[11px] shrink-0 rounded-full ring-[3px] ring-[var(--surface)]", EVENT_DOT[e.tone ?? "neutral"], i === 0 && "outline outline-1 outline-offset-2 outline-[var(--border-strong)]")} aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <div className="text-body font-medium">{e.title}</div>
              <time className="wb-num shrink-0 text-cap text-subtle" dateTime={e.at.toISOString()} title={formatDateTime(e.at)}>{formatRelative(e.at)}</time>
            </div>
            {e.detail && <div className="mt-0.5 text-meta text-muted">{e.detail}</div>}
            <div className="mt-0.5 text-cap text-subtle">{formatDateTime(e.at)}{e.actor ? ` · ${e.actor}` : ""}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
