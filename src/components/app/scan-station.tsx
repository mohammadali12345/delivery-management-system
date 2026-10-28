"use client";
// One scan station used by all five scan flows. In Phase 1 it runs in LOOKUP mode:
// codes are resolved against real orders, but nothing is recorded and custody is
// never changed. The recording pipeline (idempotent ScanEvents) is Phase 3.
import { Eye, ListChecks } from "lucide-react";
import { lookupAction } from "@/app/(app)/orders/actions";
import { Card } from "@/components/ui/primitives";
import { RecentScans, ScanFeedback, ScanInput, useScanSession } from "./scan";

export function ScanStation({ title, expected }: { title: string; expected?: { label: string; value: number }[] }) {
  const { items, latest, scan, busy } = useScanSession(lookupAction);
  const ok = items.filter((i) => i.status === "ok").length;
  const problems = items.length - ok;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[14px] font-semibold">{title}</h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-info-soft px-2.5 py-0.5 text-[11.5px] font-medium text-info-fg">
              <Eye className="size-3.5" /> Lookup mode — scans are not recorded
            </span>
          </div>
          <ScanInput onScan={scan} disabled={busy} />
          <div className="mt-4">
            <ScanFeedback outcome={latest} />
          </div>
        </Card>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Looked up", value: items.length, cls: "text-fg" },
            { label: "Matched", value: ok, cls: "text-success-fg" },
            { label: "Problems", value: problems, cls: problems ? "text-danger-fg" : "text-fg" },
          ].map((s) => (
            <Card key={s.label} className="px-4 py-3">
              <div className="text-[12px] text-muted">{s.label}</div>
              <div className={`tabular mt-1 text-[22px] font-semibold ${s.cls}`}>{s.value}</div>
            </Card>
          ))}
        </div>
        {expected && (
          <Card className="px-4 py-3">
            <div className="mb-2 flex items-center gap-2 text-[12.5px] font-medium text-muted">
              <ListChecks className="size-4" /> Batch progress (from current data)
            </div>
            <div className="flex flex-wrap gap-6">
              {expected.map((e) => (
                <div key={e.label}>
                  <div className="tabular text-[18px] font-semibold">{e.value}</div>
                  <div className="text-[12px] text-muted">{e.label}</div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>
      <Card className="h-fit overflow-hidden">
        <div className="border-b border-border px-4 py-3 text-[13.5px] font-semibold">Recent scans</div>
        <div className="max-h-[520px] overflow-auto">
          <RecentScans items={items} />
        </div>
      </Card>
    </div>
  );
}
