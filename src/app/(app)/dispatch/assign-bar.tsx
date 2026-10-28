"use client";

import { useState } from "react";
import { Truck } from "lucide-react";
import { Tip } from "@/components/ui/overlays";

/** Driver picker inside the bulk bar. Assignment itself is Phase 4, so the action stays disabled. */
export function AssignBar({ drivers }: { drivers: { id: string; name: string }[] }) {
  const [driver, setDriver] = useState("");
  return (
    <div className="flex items-center gap-2">
      <select
        value={driver}
        onChange={(e) => setDriver(e.target.value)}
        aria-label="Driver"
        className="h-8 rounded-md border border-white/15 bg-white/5 px-2 text-[12.5px] text-white focus:outline-none"
      >
        <option value="" className="text-black">Choose driver…</option>
        {drivers.map((d) => (
          <option key={d.id} value={d.id} className="text-black">{d.name}</option>
        ))}
      </select>
      <Tip content="Dispatch batches & loading scans arrive in Phase 4">
        <span>
          <button disabled className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white/10 px-3 text-[12.5px] font-medium text-white/50">
            <Truck className="size-3.5" /> Assign
          </button>
        </span>
      </Tip>
    </div>
  );
}
