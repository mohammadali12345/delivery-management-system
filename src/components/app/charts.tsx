"use client";

import { useReducedMotion } from "motion/react";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useSyncExternalStore } from "react";

type Series = { day: string; created: number; delivered: number; cancelled: number };

const tick = { fill: "var(--text-subtle)", fontSize: 11.5 };
const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** Recharts measures the DOM, so render only on the client to avoid hydration mismatches. */
const noopSubscribe = () => () => {};
function useMounted() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[12px] shadow-md">
      <div className="mb-1 font-medium text-fg">{label && fmtDay(label)}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2 text-muted">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="capitalize">{p.name}</span>
          <span className="tabular ms-auto ps-4 font-medium text-fg">{p.value}</span>
        </div>
      ))}
    </div>
  );
}

export function DeliveryTrendChart({ data }: { data: Series[] }) {
  const mounted = useMounted();
  const reduce = useReducedMotion();
  const keys = [
    { k: "created", color: "var(--chart-1)" },
    { k: "delivered", color: "var(--chart-2)" },
    { k: "cancelled", color: "var(--chart-4)" },
  ] as const;
  return (
    <div className="h-[260px] w-full">
      {mounted && (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <defs>
              {keys.map(({ k, color }) => (
                <linearGradient key={k} id={`g-${k}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={k === "cancelled" ? 0.12 : 0.22} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 4" vertical={false} />
            <XAxis dataKey="day" tickFormatter={fmtDay} tick={tick} axisLine={false} tickLine={false} minTickGap={28} />
            <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} width={40} />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }} />
            {keys.map(({ k, color }) => (
              <Area
                key={k}
                type="monotone"
                dataKey={k}
                stroke={color}
                strokeWidth={k === "cancelled" ? 1.5 : 2}
                fill={`url(#g-${k})`}
                isAnimationActive={!reduce}
                animationDuration={700}
                dot={false}
                activeDot={{ r: 3.5, strokeWidth: 0 }}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

export function DonutChart({ data, total, label }: { data: { name: string; value: number; color: string }[]; total: number; label: string }) {
  const mounted = useMounted();
  const reduce = useReducedMotion();
  return (
    <div className="relative mx-auto size-[180px]">
      {mounted && (
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={62} outerRadius={84} paddingAngle={2} cornerRadius={3} stroke="none" isAnimationActive={!reduce} animationDuration={700}>
              {data.map((d) => (
                <Cell key={d.name} fill={d.color} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) =>
                active && payload?.[0] ? (
                  <div className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] shadow-md">
                    <span className="font-medium">{payload[0].name}</span> · <span className="tabular">{String(payload[0].value)}</span>
                  </div>
                ) : null
              }
            />
          </PieChart>
        </ResponsiveContainer>
      )}
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="tabular text-[22px] font-semibold tracking-[-0.02em]">{total.toLocaleString()}</div>
          <div className="text-[11.5px] text-muted">{label}</div>
        </div>
      </div>
    </div>
  );
}
