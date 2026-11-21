"use client";
// Waybill motion primitives. Rules (docs/design/04-COMPONENTS.md §Motion):
// transform/opacity only; ≤ 320 ms; first-load reveals only, never on every
// re-render; numbers animate once per session; everything is static under
// prefers-reduced-motion. Operational feedback (scans, saves) never waits on motion.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { animate, motion, useReducedMotion } from "motion/react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

const EASE = [0.2, 0.8, 0.2, 1] as const;

/** Fade-up reveal for page sections, staggered by index (≤ 6 per page). */
export function Reveal({ index = 0, className, children }: { index?: number; className?: string; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, delay: Math.min(index, 6) * 0.04, ease: EASE }}>
      {children}
    </motion.div>
  );
}

const seen = new Set<string>();

/** Counts up to `value` the first time `id` is shown in this tab; afterwards renders instantly. */
export function Num({ id, value, format = (n) => Math.round(n).toLocaleString("en-US"), className }: { id: string; value: number; format?: (n: number) => string; className?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce || seen.has(id)) {
      el.textContent = format(value);
      return;
    }
    seen.add(id);
    const c = animate(0, value, { duration: 0.7, ease: EASE, onUpdate: (v) => (el.textContent = format(v)) });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- format is a pure formatter
  }, [id, value, reduce]);
  return (
    <span ref={ref} className={cn("wb-num", className)}>
      {format(value)}
    </span>
  );
}

export type TabItem = { href: string; label: React.ReactNode; active: boolean; count?: number; alert?: boolean };

/** Link tabs with a travelling indicator (underline or pill). Server-driven state via URL. */
export function LinkTabs({ id, label, items, variant = "underline", className }: { id: string; label: string; items: TabItem[]; variant?: "underline" | "pill"; className?: string }) {
  const reduce = useReducedMotion();
  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 520, damping: 40, mass: 0.7 };
  if (variant === "pill") {
    return (
      <nav aria-label={label} className={cn("relative inline-flex rounded-[var(--r-md)] border border-border bg-surface-3/70 p-[3px]", className)}>
        {items.map((i) => (
          <Link key={i.href} href={i.href} scroll={false} aria-current={i.active ? "true" : undefined} className={cn("relative inline-flex h-7 items-center rounded-[var(--r-sm)] px-2.5 text-meta font-medium transition-colors", i.active ? "text-fg" : "text-muted hover:text-fg")}>
            {i.active && <motion.span layoutId={`${id}-pill`} transition={spring} className="absolute inset-0 rounded-[var(--r-sm)] bg-surface shadow-[var(--highlight),var(--shadow-sm)]" aria-hidden />}
            <span className="relative">{i.label}</span>
          </Link>
        ))}
      </nav>
    );
  }
  return (
    <nav aria-label={label} className={cn("-mx-1 flex gap-1 overflow-x-auto px-1 scrollbar-thin", className)}>
      {items.map((i) => (
        <Link key={i.href} href={i.href} scroll={false} aria-current={i.active ? "page" : undefined} className={cn("relative inline-flex h-10 shrink-0 items-center gap-2 px-2.5 text-body font-medium transition-colors", i.active ? "text-fg" : "text-muted hover:text-fg")}>
          {i.label}
          {i.count !== undefined && (
            <span className={cn("wb-num rounded-full px-1.5 text-cap font-medium", i.alert && i.count > 0 ? "bg-danger-soft text-danger-fg" : i.active ? "bg-primary-soft text-primary-soft-fg" : "bg-surface-3 text-muted")}>{i.count.toLocaleString()}</span>
          )}
          {i.active && <motion.span layoutId={`${id}-line`} transition={spring} className="absolute inset-x-1.5 -bottom-px h-[2px] rounded-full bg-[var(--text)]" aria-hidden />}
        </Link>
      ))}
    </nav>
  );
}

/** Tracking code as a waybill label strip, with copy-to-clipboard feedback. */
export function WaybillCode({ code, size = "md", className }: { code: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard unavailable: nothing to do */
    }
  };
  return (
    <span className={cn("wb-label group", size === "lg" ? "h-9 px-2.5 text-h3" : size === "sm" ? "h-[22px] text-meta" : "h-7 text-ui", className)}>
      <span className="truncate">{code}</span>
      <button type="button" onClick={copy} className="grid size-5 shrink-0 place-items-center rounded-[3px] text-subtle opacity-60 transition-[opacity,color] hover:text-fg group-hover:opacity-100 focus-visible:opacity-100" aria-label={copied ? "Copied" : `Copy ${code}`}>
        {copied ? <Check className="size-3.5 text-success-fg" /> : <Copy className="size-3" />}
      </button>
    </span>
  );
}
