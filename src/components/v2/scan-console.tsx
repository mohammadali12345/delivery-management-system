"use client";
// v2 scanning console. Same recorded-scan queue as the current workspace
// (useScanQueue: ordered, retried with the same scan id, server is the source of
// truth); only the layout changes: a large always-focused input, one big result
// card readable from a distance, and large counters. No layout animation — a
// short colour flash only.
import { CircleCheck, CircleHelp, Loader2, ScanLine, TriangleAlert, Volume2, VolumeX, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { Kbd } from "@/components/ui/primitives";
import { ItemsPanel, useScanQueue, VERB, type Kind } from "@/components/app/batch-workspace";
import { RecentScans, ScanInput, type ScanOutcome } from "@/components/app/scan";

const TONE = {
  ok: { Icon: CircleCheck, bar: "bg-success", text: "text-success-fg", soft: "bg-success-soft", flash: "var(--success)" },
  warn: { Icon: TriangleAlert, bar: "bg-warning", text: "text-warning-fg", soft: "bg-warning-soft", flash: "var(--warning)" },
  error: { Icon: CircleHelp, bar: "bg-danger", text: "text-danger-fg", soft: "bg-danger-soft", flash: "var(--danger)" },
};

function ResultCard({ outcome }: { outcome: ScanOutcome | null }) {
  if (!outcome) {
    return (
      <div className="grid min-h-[160px] place-items-center rounded-[var(--r-lg)] border border-dashed border-border-strong text-center">
        <div>
          <ScanLine className="mx-auto size-6 text-subtle" aria-hidden />
          <p className="mt-2 text-body text-muted">Ready: scan the first package</p>
        </div>
      </div>
    );
  }
  const t = TONE[outcome.status];
  const m = outcome.meta;
  return (
    <div key={outcome.id} role="status" aria-live="assertive" className={cn("relative flex min-h-[160px] overflow-hidden rounded-[var(--r-lg)] border border-border", t.soft)}>
      <span className={cn("w-1.5 shrink-0", t.bar)} aria-hidden />
      <span className="pointer-events-none absolute inset-0" style={{ background: t.flash, animation: "v2-flash 420ms ease-out forwards", opacity: 0 }} aria-hidden />
      <div className="flex min-w-0 flex-1 items-center gap-4 px-4 py-4 sm:gap-5 sm:px-6">
        <t.Icon className={cn("size-10 shrink-0 sm:size-12", t.text)} strokeWidth={1.8} aria-hidden />
        <div className="min-w-0">
          <div className={cn("text-ui font-semibold uppercase tracking-[0.06em]", t.text)}>{m?.label ?? outcome.title}</div>
          <div className="wb-code mt-1 truncate text-h2 font-semibold text-fg">{m?.trackingCode ?? outcome.code}</div>
          <div className="mt-0.5 truncate text-ui text-fg">
            {m?.customerName ? <span className="font-medium">{m.customerName}</span> : <span className="wb-code text-muted">{outcome.code}</span>}
            {m?.route && <span className="text-muted"> · {m.route}</span>}
          </div>
          <div className="mt-0.5 text-body text-muted">{m?.message ?? outcome.detail}</div>
        </div>
      </div>
    </div>
  );
}

export function ScanConsole({ batch, initialRecent }: { batch: { id: string; code: string; type: Kind }; initialRecent: ScanOutcome[] }) {
  const verbs = VERB[batch.type];
  const { items, progress, recent, pending, offline, sessionStats, latest, sound, toggleSound, enqueue, simulation } = useScanQueue(batch, initialRecent);
  const total = Math.max(progress.expected, 1);
  const pct = Math.min(100, Math.round((progress.scanned / total) * 100));
  const complete = progress.expected > 0 && progress.pending === 0;

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_400px] [&>*]:min-w-0">
      <div className="space-y-4">
        <section className="wb-card p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-ui font-semibold">Scan packages</h2>
            <div className="flex items-center gap-2">
              {offline && <span className="inline-flex items-center gap-1.5 rounded-[var(--r-md)] bg-danger-soft px-2.5 py-0.5 text-meta font-medium text-danger-fg"><WifiOff className="size-3.5" /> Reconnecting — keep scanning</span>}
              {pending > 0 && <span className="inline-flex items-center gap-1.5 rounded-[var(--r-md)] bg-info-soft px-2.5 py-0.5 text-meta font-medium text-info-fg" aria-live="polite"><Loader2 className="size-3.5 animate-spin" /> Sending {pending}</span>}
              <button type="button" onClick={toggleSound} className="inline-flex size-9 items-center justify-center rounded-[var(--r-md)] text-muted hover:bg-surface-3 hover:text-fg" aria-label={sound ? "Mute scan sounds" : "Turn scan sounds on"}>
                {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
              </button>
            </div>
          </div>
          <ScanInput onScan={enqueue} />
          <p className="mt-2 text-meta text-subtle">Invoice barcode or tracking code. The box stays focused; when typing by hand, press <Kbd>Enter</Kbd></p>
          <div className="mt-4">
            <ResultCard outcome={latest} />
          </div>
        </section>

        <section className="wb-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-5">
            <span className="text-ui font-semibold">Scan log</span>
            <span className="text-meta text-subtle">
              This session: <span className="wb-num font-medium text-success-fg">{sessionStats.ok}</span> accepted · <span className={cn("wb-num font-medium", sessionStats.problems ? "text-danger-fg" : "text-fg")}>{sessionStats.problems}</span> problems
            </span>
          </div>
          <div className="max-h-[360px] overflow-auto scrollbar-thin">
            <RecentScans items={recent} />
          </div>
        </section>
      </div>

      <div className="space-y-4 xl:sticky xl:top-4 xl:self-start">
        <section className="wb-card p-4 sm:p-5" aria-label="Progress">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-meta font-medium text-muted">{verbs.done}</div>
              <div className="wb-fig mt-1 text-display font-semibold leading-none">
                {progress.scanned}
                <span className="text-h3 font-medium text-subtle"> / {progress.expected}</span>
              </div>
            </div>
            <div className={cn("wb-num text-body font-medium", complete ? "text-success-fg" : "text-muted")}>{complete ? "All expected scanned" : `${pct}%`}</div>
          </div>
          <div className="mt-3 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={progress.expected} aria-valuenow={progress.scanned} aria-label="Scan progress">
            <div className="h-full bg-success transition-[width] duration-150" style={{ width: `${(progress.scanned / total) * 100}%` }} />
            {progress.missing > 0 && <div className="h-full bg-danger" style={{ width: `${(progress.missing / total) * 100}%` }} />}
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-2">
            {[
              { l: progress.missing ? "Missing" : "Remaining", v: progress.missing || progress.pending, c: progress.missing ? "text-danger-fg" : "" },
              { l: "Not on list", v: progress.unexpected, c: progress.unexpected ? "text-warning-fg" : "" },
              { l: "Problems", v: sessionStats.problems, c: sessionStats.problems ? "text-danger-fg" : "" },
            ].map((s) => (
              <div key={s.l} className="wb-well px-3 py-2">
                <dt className="text-cap text-muted">{s.l}</dt>
                <dd className={cn("wb-num text-h3 font-semibold", s.c)}>{s.v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <ItemsPanel items={items} verbs={verbs} showMerchant={batch.type !== "PICKUP" && batch.type !== "MERCHANT_RETURN"} simulation={simulation} />
      </div>
    </div>
  );
}
