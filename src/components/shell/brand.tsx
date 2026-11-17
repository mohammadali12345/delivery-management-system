import { cn } from "@/lib/utils";
import { PRODUCT_NAME } from "@/lib/brand";

/** Placeholder product mark until the client's brand is supplied (OPEN_QUESTIONS #16). Name: NEXT_PUBLIC_PRODUCT_NAME. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative grid size-8 shrink-0 place-items-center rounded-[9px] bg-gradient-to-br from-[#6d6af5] to-[#4338ca] shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_4px_12px_-2px_rgb(79_70_229/0.55)]",
        className,
      )}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" className="size-[18px] text-white" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 17V7a3 3 0 0 1 3-3h5a4 4 0 0 1 0 8H8" />
        <path d="m11 12 6 8" />
        <circle cx="19.5" cy="7.5" r="1.5" fill="currentColor" stroke="none" />
      </svg>
    </span>
  );
}

export function BrandWordmark({ companyName }: { companyName: string }) {
  return (
    <div className="min-w-0 leading-tight">
      <div className="truncate text-[14px] font-semibold tracking-[-0.01em] text-white">{PRODUCT_NAME}</div>
      <div className="truncate text-[11.5px] text-nav-muted">{companyName}</div>
    </div>
  );
}
