import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CountUp, FadeIn } from "./motion";

export { CountUp };

const TONES = {
  primary: "text-primary bg-primary-soft",
  success: "text-success bg-success-soft",
  warning: "text-warning bg-warning-soft",
  danger: "text-danger bg-danger-soft",
  info: "text-info bg-info-soft",
  neutral: "text-neutral-fg bg-neutral-soft",
} as const;

/** Hover tone in the Midnight preview: the colour of what the card counts. */
const STAT_TONE = { primary: "blue", success: "green", warning: "amber", danger: "red", info: "cyan", neutral: undefined } as const;

export function StatCard({
  label,
  value,
  display,
  format,
  icon: Icon,
  tone = "neutral",
  hint,
  href,
  index = 0,
}: {
  label: string;
  /** Numeric value animates; `display` overrides with preformatted text (e.g. money). */
  value?: number;
  display?: React.ReactNode;
  format?: "number" | "percent";
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  hint?: React.ReactNode;
  href?: string;
  index?: number;
}) {
  const body = (
    <FadeIn
      index={index}
      tone={STAT_TONE[tone]}
      className={cn(
        "wb-card mn-lit group relative h-full overflow-hidden rounded-lg border border-border bg-surface p-4 shadow-xs transition-[border-color,box-shadow,transform] duration-200",
        href && "hover:-translate-y-px hover:border-border-strong hover:shadow-md",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[12.5px] font-medium text-muted">{label}</span>
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-md", TONES[tone])}>
          <Icon className="size-[15px]" strokeWidth={2} aria-hidden />
        </span>
      </div>
      <div className="mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.025em] text-fg">
        {display ?? <CountUp value={value ?? 0} format={format} />}
      </div>
      {hint && <div className="mt-2 truncate text-[12px] text-muted">{hint}</div>}
    </FadeIn>
  );
  return href ? (
    <Link href={href} className="block h-full rounded-lg">
      {body}
    </Link>
  ) : (
    body
  );
}
