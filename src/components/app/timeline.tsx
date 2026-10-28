import { CircleDot, Banknote, MapPin, ScanLine, PlusCircle } from "lucide-react";
import { cn, formatDateTime, formatRelative } from "@/lib/utils";

export type TimelineItem = {
  id: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  at: Date;
  actor?: string | null;
  kind?: "create" | "status" | "custody" | "finance" | "scan";
};

const ICONS = { create: PlusCircle, status: CircleDot, custody: MapPin, finance: Banknote, scan: ScanLine };
const TONES = {
  create: "text-primary bg-primary-soft",
  status: "text-info bg-info-soft",
  custody: "text-success bg-success-soft",
  finance: "text-warning bg-warning-soft",
  scan: "text-neutral-fg bg-neutral-soft",
};

export function ActivityTimeline({ items, className, relative }: { items: TimelineItem[]; className?: string; relative?: boolean }) {
  return (
    <ol className={cn("relative", className)}>
      {items.map((item, i) => {
        const kind = item.kind ?? "status";
        const Icon = ICONS[kind];
        return (
          <li key={item.id} className="relative flex gap-3 pb-5 last:pb-0">
            {i < items.length - 1 && <span className="absolute start-[13px] top-7 h-[calc(100%-24px)] w-px bg-border" aria-hidden />}
            <span className={cn("relative mt-0.5 grid size-[27px] shrink-0 place-items-center rounded-full ring-4 ring-surface", TONES[kind])}>
              <Icon className="size-3.5" strokeWidth={2.2} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-fg">{item.title}</div>
              {item.description && <div className="mt-0.5 text-[12.5px] text-muted">{item.description}</div>}
              <div className="mt-0.5 text-[11.5px] text-subtle">
                <time dateTime={item.at.toISOString()} title={formatDateTime(item.at)}>
                  {relative ? formatRelative(item.at) : formatDateTime(item.at)}
                </time>
                {item.actor && <> · {item.actor}</>}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
