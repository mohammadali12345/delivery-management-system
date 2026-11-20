// v2 shipment cells: a compact stage tracker and a person chip. Server-safe.
import { CircleAlert, CircleHelp, Undo2 } from "lucide-react";
import type { Custody, OrderStatus, ReturnStage } from "@/generated/prisma/enums";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import { cn, initials } from "@/lib/utils";

const STEPS = ["Registered", "Picked up", "Warehouse", "Out", "Delivered"] as const;

function stepOf(status: OrderStatus): number {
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

const RETURN_LABEL: Partial<Record<ReturnStage, string>> = {
  RETURN_PENDING: "Return pending",
  RETURNING_TO_WAREHOUSE: "Returning",
  RECEIVED_AT_WAREHOUSE: "Return at warehouse",
  READY_FOR_MERCHANT: "Ready for merchant",
  RETURNED_TO_MERCHANT: "Returned to merchant",
  CLOSED: "Return closed",
};

/** Five-step tracker + status text. Cancelled shows the return stage; missing / lost are flagged in red. */
export function StageTrack({ status, custody, returnStage, attempts }: { status: OrderStatus; custody: Custody; returnStage: ReturnStage; attempts?: number }) {
  const step = stepOf(status);
  const exception = custody === "MISSING" || custody === "LOST";
  const cancelled = status === "CANCELLED";
  const label = exception
    ? custody === "LOST" ? "Lost" : `Missing · was ${ORDER_STATUS_LABEL[status].toLowerCase()}`
    : cancelled ? RETURN_LABEL[returnStage] ?? "Cancelled"
    : status === "ATTEMPTED" ? `Attempted${attempts ? ` ×${attempts}` : ""}`
    : ORDER_STATUS_LABEL[status];
  const Icon = exception ? CircleHelp : cancelled ? Undo2 : status === "ATTEMPTED" || status === "POSTPONED" ? CircleAlert : null;
  return (
    <div className="min-w-[132px]">
      <div className="flex items-center gap-[3px]" aria-hidden>
        {STEPS.map((s, i) => (
          <span
            key={s}
            className={cn(
              "h-[5px] flex-1 rounded-full",
              exception ? (i <= Math.max(step, 0) ? "bg-danger/70" : "bg-surface-3")
              : cancelled ? (i === 0 || returnStage === "RETURNED_TO_MERCHANT" || returnStage === "CLOSED" ? "bg-[var(--status-serious)]" : "bg-surface-3")
              : i < step ? "bg-[var(--stage-3)]" : i === step ? (step === 4 ? "bg-success" : "bg-primary") : "bg-surface-3",
            )}
          />
        ))}
      </div>
      <div className={cn("mt-1.5 flex items-center gap-1 text-[12px] font-medium", exception ? "text-danger-fg" : cancelled ? "text-warning-fg" : status === "DELIVERED" ? "text-success-fg" : "text-fg")}>
        {Icon && <Icon className="size-3.5 shrink-0" aria-hidden />}
        <span className="truncate">{label}</span>
      </div>
    </div>
  );
}

export function PersonChip({ name, role }: { name: string | null | undefined; role?: string }) {
  if (!name) return <span className="text-subtle">—</span>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-3 text-[10.5px] font-semibold text-muted">{initials(name)}</span>
      <span className="min-w-0">
        <span className="block truncate">{name}</span>
        {role && <span className="block truncate text-[11px] text-subtle">{role}</span>}
      </span>
    </span>
  );
}
