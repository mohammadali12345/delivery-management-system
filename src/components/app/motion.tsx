"use client";

import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useEffect } from "react";
import { cn } from "@/lib/utils";

/** Staggered fade-up for cards. */
export function FadeIn({ index = 0, className, children, tone }: { index?: number; className?: string; children: React.ReactNode; tone?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: index * 0.035, ease: [0.16, 1, 0.3, 1] }}
      className={className}
      data-tone={tone}
    >
      {children}
    </motion.div>
  );
}

export function CountUp({ value, format = "number", className }: { value: number; format?: "number" | "percent"; className?: string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(reduce ? value : 0);
  const text = useTransform(mv, (v) =>
    format === "percent" ? `${v.toFixed(1)}%` : new Intl.NumberFormat("en-US").format(Math.round(v)),
  );
  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    const controls = animate(mv, value, { duration: 0.9, ease: [0.16, 1, 0.3, 1] });
    return () => controls.stop();
  }, [value, reduce, mv]);
  return <motion.span className={cn("tabular", className)}>{text}</motion.span>;
}
