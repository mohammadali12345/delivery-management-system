// Status language: colour + icon + label, never colour alone (DESIGN_SYSTEM.md).
// Lifecycle badges are filled; custody and financial badges are outlined.
import { DRIVER_STAGE_HINT, DRIVER_STAGE_LABEL, DRIVER_STAGE_TONE, type DriverStage } from "@/domain/state/driver-stage";
import {
  ArchiveX,
  ClipboardList,
  Ban,
  Banknote,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleHelp,
  Clock,
  Hourglass,
  MapPinned,
  PackageCheck,
  PackageOpen,
  RotateCcw,
  Store,
  Truck,
  Undo2,
  User,
  Warehouse,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import type { CodStatus, Custody, MerchantFinStatus, OrderStatus, ReturnStage } from "@/generated/prisma/enums";
import { Badge } from "@/components/ui/primitives";

type Tone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";
type Meta = { label: string; tone: Tone; icon: LucideIcon };

export const ORDER_STATUS: Record<OrderStatus, Meta> = {
  PENDING_VALIDATION: { label: "Pending validation", tone: "warning", icon: Hourglass },
  REJECTED: { label: "Rejected", tone: "danger", icon: XCircle },
  REGISTERED: { label: "Pending pickup", tone: "warning", icon: Clock },
  VOIDED: { label: "Voided", tone: "neutral", icon: Ban },
  PICKED_UP: { label: "In transit", tone: "info", icon: PackageOpen },
  IN_WAREHOUSE: { label: "In warehouse", tone: "primary", icon: Warehouse },
  OUT_FOR_DELIVERY: { label: "Out for delivery", tone: "primary", icon: Truck },
  ATTEMPTED: { label: "Attempted", tone: "warning", icon: RotateCcw },
  POSTPONED: { label: "Postponed", tone: "warning", icon: Clock },
  DELIVERED: { label: "Delivered", tone: "success", icon: CircleCheck },
  CANCELLED: { label: "Cancelled", tone: "danger", icon: XCircle },
  LOST: { label: "Lost", tone: "danger", icon: CircleHelp },
};

export const RETURN_STAGE: Record<ReturnStage, Meta> = {
  NONE: { label: "—", tone: "neutral", icon: CircleDashed },
  RETURN_PENDING: { label: "Return pending", tone: "warning", icon: Hourglass },
  RETURNING_TO_WAREHOUSE: { label: "Returning to warehouse", tone: "info", icon: Undo2 },
  RECEIVED_AT_WAREHOUSE: { label: "Received back", tone: "primary", icon: Warehouse },
  READY_FOR_MERCHANT: { label: "Ready for merchant", tone: "primary", icon: PackageCheck },
  RETURNED_TO_MERCHANT: { label: "Returned to merchant", tone: "success", icon: Store },
  CLOSED: { label: "Return closed", tone: "neutral", icon: ArchiveX },
};

export const CUSTODY: Record<Custody, Meta> = {
  AT_MERCHANT: { label: "At merchant", tone: "neutral", icon: Store },
  WITH_PICKUP_AGENT: { label: "With pickup agent", tone: "info", icon: User },
  AT_WAREHOUSE: { label: "At warehouse", tone: "primary", icon: Warehouse },
  WITH_DRIVER: { label: "With driver", tone: "info", icon: Truck },
  DELIVERED_TO_RECIPIENT: { label: "With recipient", tone: "success", icon: MapPinned },
  RETURNED_TO_MERCHANT: { label: "Back at merchant", tone: "neutral", icon: Store },
  MISSING: { label: "Missing", tone: "danger", icon: CircleHelp },
  LOST: { label: "Lost", tone: "danger", icon: XCircle },
};

export const MERCHANT_FIN: Record<MerchantFinStatus, Meta> = {
  NOT_ELIGIBLE: { label: "Not eligible", tone: "neutral", icon: CircleDashed },
  ELIGIBLE: { label: "Eligible for advance", tone: "warning", icon: CircleDot },
  IN_ADVANCE_DRAFT: { label: "In advance draft", tone: "info", icon: Hourglass },
  ADVANCE_APPROVED: { label: "Advance approved", tone: "primary", icon: CircleCheck },
  ADVANCE_PAID: { label: "Advance paid", tone: "success", icon: Banknote },
  ADJUSTMENT_PENDING: { label: "Adjustment pending", tone: "danger", icon: Hourglass },
  ADJUSTED: { label: "Adjusted", tone: "neutral", icon: CircleCheck },
};

export const COD_STATUS: Record<CodStatus, Meta> = {
  NOT_COLLECTED: { label: "COD not collected", tone: "neutral", icon: CircleDashed },
  HELD_BY_DRIVER: { label: "COD with driver", tone: "warning", icon: Banknote },
  SETTLED: { label: "COD settled", tone: "success", icon: CircleCheck },
  NOT_APPLICABLE: { label: "No COD", tone: "neutral", icon: Ban },
};

function MetaBadge({ meta, outline, className }: { meta: Meta; outline?: boolean; className?: string }) {
  const Icon = meta.icon;
  return (
    <Badge tone={meta.tone} outline={outline} className={className}>
      <Icon aria-hidden strokeWidth={2.2} />
      {meta.label}
    </Badge>
  );
}

export function OrderStatusBadge({ status, className }: { status: OrderStatus; className?: string }) {
  return <MetaBadge meta={ORDER_STATUS[status]} className={className} />;
}
export function ReturnStageBadge({ stage }: { stage: ReturnStage }) {
  return <MetaBadge meta={RETURN_STAGE[stage]} outline />;
}
export function CustodyBadge({ custody }: { custody: Custody }) {
  return <MetaBadge meta={CUSTODY[custody]} outline />;
}
export function MerchantFinBadge({ status }: { status: MerchantFinStatus }) {
  return <MetaBadge meta={MERCHANT_FIN[status]} outline />;
}
export function CodStatusBadge({ status }: { status: CodStatus }) {
  return <MetaBadge meta={COD_STATUS[status]} outline />;
}

export function DriverStageBadge({ stage }: { stage: import("@/domain/state/driver-stage").DriverStage | null }) {
  if (!stage) return <span className="text-[12px] text-subtle">—</span>;
  return <Badge tone={DRIVER_STAGE_TONE[stage]} title={DRIVER_STAGE_HINT[stage]}>{DRIVER_STAGE_LABEL[stage]}</Badge>;
}
