"use client";
// Recorded scanning workspace shared by every batch type: pickup, warehouse
// receipt, dispatch loading, return check-in and merchant handover. Built for
// keyboard-wedge scanners:
// - the input is never disabled; codes are queued and sent one at a time in order
// - every code gets a clientScanId; network failures are retried with the SAME id,
//   so the server replays instead of recording twice
// - the server response (not the client) is the source of truth for counts
import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import Link from "next/link";
import { CheckCheck, CircleCheck, CircleHelp, Clock, FastForward, FlaskConical, Loader2, RefreshCw, Search, Volume2, VolumeX, WifiOff } from "lucide-react";
import { toast } from "sonner";
import type { ScanResponse } from "@/server/modules/scanning/engine";
import type { BatchProgress } from "@/server/modules/batches/queries";
import { SCAN_RESULT_META } from "@/domain/scan-results";
import { SIMULATED_SCAN_DEVICE } from "@/domain/scan-simulation";
import { closeBatchAction, refreshPickupAction, scanAction } from "@/app/(app)/batches/actions";
import { cn, formatTime } from "@/lib/utils";
import { Badge, Card, Kbd, Label, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/overlays";
import { beep, RecentScans, ScanFeedback, ScanInput, type ScanOutcome } from "./scan";

export type WorkspaceItem = {
  orderId: string;
  trackingCode: string;
  barcode: string;
  customerName: string;
  zoneName: string;
  merchantName: string;
  expected: boolean;
  result: "PENDING" | "SCANNED" | "MISSING" | "UNEXPECTED";
  scannedAt: string | null;
};

export type Kind = "PICKUP" | "WAREHOUSE_RECEIPT" | "DISPATCH" | "RETURN_RECEIPT" | "MERCHANT_RETURN";

export const VERB: Record<Kind, { done: string; doneShort: string; remaining: string; closeTitle: string; missingHelp: string; notePlaceholder: string; emptyCancels?: string }> = {
  PICKUP: {
    done: "Collected",
    doneShort: "collected",
    remaining: "Still at merchant",
    closeTitle: "Review & close pickup",
    missingHelp: "Packages not scanned stay at the merchant and are expected again in the next pickup.",
    notePlaceholder: "e.g. Merchant could not find 2 parcels",
    emptyCancels: "Nothing was collected — the batch will be recorded as cancelled.",
  },
  WAREHOUSE_RECEIPT: {
    done: "Received",
    doneShort: "received",
    remaining: "Not yet received",
    closeTitle: "Review & close receipt",
    missingHelp: "Packages not scanned are marked MISSING (last held by the pickup employee) and appear in the missing-packages queue.",
    notePlaceholder: "e.g. Not in the handover bag — checked the van",
  },
  DISPATCH: {
    done: "Loaded",
    doneShort: "loaded",
    remaining: "Not loaded yet",
    closeTitle: "Review & close loading",
    missingHelp: "Packages not loaded stay in the warehouse and become free to assign again.",
    notePlaceholder: "e.g. Two parcels not found on the shelf",
    emptyCancels: "Nothing was loaded — the run will be recorded as cancelled.",
  },
  RETURN_RECEIPT: {
    done: "Checked in",
    doneShort: "checked in",
    remaining: "Still with driver",
    closeTitle: "Review & close check-in",
    missingHelp: "Packages the driver did not bring back are marked MISSING (still attributed to the driver) and appear in the missing-packages queue.",
    notePlaceholder: "e.g. Driver says the customer kept it — checking",
  },
  MERCHANT_RETURN: {
    done: "Handed over",
    doneShort: "handed over",
    remaining: "Not handed over",
    closeTitle: "Review & close handover",
    missingHelp: "Packages not handed over stay in the warehouse and are listed again in the next handover.",
    notePlaceholder: "e.g. Merchant will collect the rest next week",
    emptyCancels: "Nothing was handed over — the handover will be recorded as cancelled.",
  },
};

/** Random id that also works on plain-http LAN devices (no crypto.randomUUID there). */
function newScanId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

const SOUND_KEY = "dms_scan_sound";
const soundListeners = new Set<() => void>();
function readSound() {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}
function useSoundSetting() {
  const on = useSyncExternalStore(
    (cb) => {
      soundListeners.add(cb);
      return () => soundListeners.delete(cb);
    },
    readSound,
    () => true,
  );
  const toggle = () => {
    try {
      localStorage.setItem(SOUND_KEY, on ? "off" : "on");
    } catch {
      /* storage blocked: setting just won't persist */
    }
    soundListeners.forEach((l) => l());
  };
  return [on, toggle] as const;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Live = {
  items: Map<string, WorkspaceItem>;
  setItems: React.Dispatch<React.SetStateAction<Map<string, WorkspaceItem>>>;
  progress: BatchProgress;
  setProgress: (p: BatchProgress) => void;
  /** Local demo mode only: "Skip scan" records a simulated scan (decided on the server). */
  simulation: boolean;
};
const LiveCtx = createContext<Live | null>(null);

/** Live batch state shared by the scanning workspace and the header's close button. */
export function BatchLiveProvider({ initialItems, initialProgress, simulation = false, children }: { initialItems: WorkspaceItem[]; initialProgress: BatchProgress; simulation?: boolean; children: React.ReactNode }) {
  const [items, setItems] = useState(() => new Map(initialItems.map((i) => [i.orderId, i])));
  const [progress, setProgress] = useState(initialProgress);
  const value = useMemo(() => ({ items, setItems, progress, setProgress, simulation }), [items, progress, simulation]);
  return <LiveCtx.Provider value={value}>{children}</LiveCtx.Provider>;
}
function useLive() {
  const live = useContext(LiveCtx);
  if (!live) throw new Error("BatchLiveProvider missing");
  return live;
}

/**
 * The recorded-scan queue: codes are sent one at a time, in order, each with its own
 * clientScanId; network failures retry with the same id (the server replays). Shared
 * by every scanning layout so they all behave identically.
 */
export function useScanQueue(batch: { id: string }, initialRecent: ScanOutcome[]) {
  const { items, setItems, progress, setProgress, simulation } = useLive();
  const [recent, setRecent] = useState<ScanOutcome[]>(initialRecent);
  const [pending, setPending] = useState(0);
  const [offline, setOffline] = useState(false);
  const [sessionStats, setSessionStats] = useState({ ok: 0, problems: 0 });
  const [latest, setLatest] = useState<ScanOutcome | null>(null);
  const [sound, toggleSound] = useSoundSetting();

  const queue = useRef<{ code: string; id: string; simulated: boolean }[]>([]);
  const [queuedSim, setQueuedSim] = useState<ReadonlySet<string>>(() => new Set());
  const running = useRef(false);

  const apply = useCallback((code: string, r: ScanResponse, simulated = false) => {
    const tag = simulated ? "Simulated scan · " : "";
    const outcome: ScanOutcome = {
      id: r.scanId,
      code,
      status: r.tone,
      title: tag + (r.order ? `${SCAN_RESULT_META[r.result].label} · ${r.order.trackingCode} · ${r.order.customerName}` : SCAN_RESULT_META[r.result].label),
      detail: r.message + (r.order ? ` · ${r.order.merchantName} → ${r.order.zoneName}` : ""),
      href: r.order ? `/orders/${r.order.id}` : undefined,
      at: new Date(),
      meta: { label: tag + SCAN_RESULT_META[r.result].label, message: r.message, trackingCode: r.order?.trackingCode, customerName: r.order?.customerName, route: r.order ? `${r.order.merchantName} → ${r.order.zoneName}` : undefined },
    };
    setLatest(outcome);
    setRecent((prev) => [outcome, ...prev.filter((p) => p.id !== outcome.id)].slice(0, 60));
    setProgress(r.progress);
    setSessionStats((s) => (r.tone === "ok" ? { ...s, ok: s.ok + 1 } : r.tone === "error" ? { ...s, problems: s.problems + 1 } : s));
    if (r.item && r.order) {
      const { item, order } = r;
      setItems((prev) => {
        const next = new Map(prev);
        const before = prev.get(item.orderId);
        next.set(item.orderId, {
          orderId: order.id,
          trackingCode: order.trackingCode,
          barcode: order.barcode,
          customerName: order.customerName,
          zoneName: order.zoneName,
          merchantName: order.merchantName,
          expected: item.expected,
          result: item.result,
          scannedAt: item.scannedAt ? new Date(item.scannedAt).toISOString() : (before?.scannedAt ?? null),
        });
        return next;
      });
    }
    if (sound) beep(r.tone);
  }, [sound, setItems, setProgress]);

  const fail = useCallback((code: string, message: string) => {
    const outcome: ScanOutcome = { id: newScanId(), code, status: "error", title: "Scan not recorded", detail: message, at: new Date(), meta: { label: "Not recorded", message } };
    setLatest(outcome);
    setRecent((prev) => [outcome, ...prev].slice(0, 60));
    setSessionStats((s) => ({ ...s, problems: s.problems + 1 }));
    if (sound) beep("error");
  }, [sound]);

  const drain = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    while (queue.current.length) {
      const job = queue.current[0]!;
      let done = false;
      for (let attempt = 0; !done; attempt++) {
        try {
          const r = await scanAction({ batchId: batch.id, code: job.code, clientScanId: job.id, device: job.simulated ? SIMULATED_SCAN_DEVICE : "web" });
          setOffline(false);
          if (r.ok) apply(job.code, r.data, job.simulated);
          else fail(job.code, r.error);
          done = true;
        } catch {
          // Network / server failure: retry with the same clientScanId (safe — the server replays).
          setOffline(true);
          if (attempt >= 4) {
            fail(job.code, "Could not reach the server — scan this package again");
            done = true;
          } else {
            await sleep([500, 1000, 2000, 4000][attempt]!);
          }
        }
      }
      queue.current.shift();
      setPending(queue.current.length);
    }
    running.current = false;
  }, [apply, fail, batch.id]);

  const enqueue = useCallback(
    (code: string) => {
      queue.current.push({ code, id: newScanId(), simulated: false });
      setPending(queue.current.length);
      void drain();
    },
    [drain],
  );

  /**
   * Demo "Skip scan": queues each package's tracking code as a simulated scan. It is
   * the same request as a real scan (same engine, permissions and transitions); the
   * server refuses it outside local demo mode. Each package is queued once.
   */
  const simulate = useCallback(
    (targets: WorkspaceItem[]) => {
      const fresh = targets.filter((t) => !queuedSim.has(t.orderId));
      if (!fresh.length) return;
      setQueuedSim((prev) => new Set([...prev, ...fresh.map((t) => t.orderId)]));
      for (const t of fresh) queue.current.push({ code: t.trackingCode, id: newScanId(), simulated: true });
      setPending(queue.current.length);
      void drain();
    },
    [drain, queuedSim],
  );
  const sim = useMemo(() => (simulation ? { simulate, isQueued: (orderId: string) => queuedSim.has(orderId) } : null), [simulation, simulate, queuedSim]);

  const all = useMemo(() => [...items.values()], [items]);
  return { items: all, progress, recent, pending, offline, sessionStats, latest, sound, toggleSound, enqueue, simulation: sim };
}

export function BatchWorkspace({ batch, initialRecent }: { batch: { id: string; code: string; type: Kind }; initialRecent: ScanOutcome[] }) {
  const verbs = VERB[batch.type];
  const { items: all, progress, recent, pending, offline, sessionStats, latest, sound, toggleSound, enqueue, simulation } = useScanQueue(batch, initialRecent);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)] [&>*]:min-w-0">
      <div className="min-w-0 space-y-4">
        <Card className="p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold">Scan packages</h2>
            <div className="flex items-center gap-2">
              {offline && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-danger-soft px-2.5 py-0.5 text-[11.5px] font-medium text-danger-fg">
                  <WifiOff className="size-3.5" /> Reconnecting…
                </span>
              )}
              {pending > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-info-soft px-2.5 py-0.5 text-[11.5px] font-medium text-info-fg" aria-live="polite">
                  <Loader2 className="size-3.5 animate-spin" /> Sending {pending}
                </span>
              )}
              <button
                type="button"
                onClick={toggleSound}
                className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-3 hover:text-fg"
                aria-label={sound ? "Mute scan sounds" : "Turn scan sounds on"}
                title={sound ? "Sound on" : "Sound off"}
              >
                {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
              </button>
            </div>
          </div>
          <ScanInput onScan={enqueue} />
          <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] text-subtle">
            Scan the invoice barcode or the internal tracking code. Press <Kbd>Enter</Kbd> if typing by hand.
          </p>
          <div className="mt-4">
            <ScanFeedback outcome={latest} />
          </div>
          <ProgressMeter progress={progress} verb={verbs.done} />
          <div className="mt-3 flex gap-4 text-[12px] text-muted">
            <span>This session: <span className="tabular font-medium text-success-fg">{sessionStats.ok}</span> accepted</span>
            <span><span className={cn("tabular font-medium", sessionStats.problems ? "text-danger-fg" : "text-fg")}>{sessionStats.problems}</span> problems</span>
          </div>
        </Card>
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <span className="text-[13.5px] font-semibold">Scan log</span>
            <span className="text-[12px] text-subtle">Every scan is recorded, including problems</span>
          </div>
          <div className="max-h-[420px] overflow-auto">
            <RecentScans items={recent} />
          </div>
        </Card>
      </div>
      <ItemsPanel items={all} verbs={verbs} showMerchant={batch.type === "WAREHOUSE_RECEIPT" || batch.type === "DISPATCH" || batch.type === "RETURN_RECEIPT"} simulation={simulation} />
    </div>
  );
}

export function ProgressMeter({ progress, verb }: { progress: BatchProgress; verb: string }) {
  const total = Math.max(progress.expected, 1);
  const pct = (n: number) => `${Math.min(100, (n / total) * 100)}%`;
  const complete = progress.expected > 0 && progress.pending === 0;
  return (
    <div className="mt-4">
      <div className="mb-1.5 flex items-baseline justify-between text-[12.5px]">
        <span className="text-muted">
          <span className="tabular text-[20px] font-semibold tracking-[-0.02em] text-fg">{progress.scanned}</span>
          <span className="tabular"> / {progress.expected}</span> expected {verb.toLowerCase()}
        </span>
        {complete ? (
          <span className="inline-flex items-center gap-1 font-medium text-success-fg"><CircleCheck className="size-4" /> All expected scanned</span>
        ) : (
          <span className="tabular text-muted">{progress.pending} remaining</span>
        )}
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={progress.expected} aria-valuenow={progress.scanned} aria-label="Scan progress">
        <div className="h-full bg-success transition-[width] duration-200" style={{ width: pct(progress.scanned) }} />
        {progress.missing > 0 && <div className="h-full bg-danger" style={{ width: pct(progress.missing) }} />}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { l: "Expected", v: progress.expected, c: "" },
          { l: verb, v: progress.scanned, c: "text-success-fg" },
          { l: progress.missing ? "Missing" : "Remaining", v: progress.missing || progress.pending, c: progress.missing ? "text-danger-fg" : "" },
          { l: "Not on list", v: progress.unexpected, c: progress.unexpected ? "text-warning-fg" : "" },
        ].map((s) => (
          <div key={s.l} className="rounded-md border border-border bg-surface-2 px-3 py-2">
            <div className="text-[11.5px] text-muted">{s.l}</div>
            <div className={cn("tabular text-[18px] font-semibold", s.c)}>{s.v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

const TABS = [
  { key: "PENDING", label: "Remaining", match: (i: WorkspaceItem) => i.result === "PENDING" || i.result === "MISSING" },
  { key: "SCANNED", label: "Scanned", match: (i: WorkspaceItem) => i.result === "SCANNED" },
  { key: "UNEXPECTED", label: "Not on list", match: (i: WorkspaceItem) => i.result === "UNEXPECTED" },
] as const;

export type Simulation = { simulate: (items: WorkspaceItem[]) => void; isQueued: (orderId: string) => boolean } | null;

export function ItemsPanel({ items, verbs, showMerchant, simulation = null }: { items: WorkspaceItem[]; verbs: (typeof VERB)[Kind]; showMerchant: boolean; simulation?: Simulation }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("PENDING");
  const [q, setQ] = useState("");
  const current = TABS.find((t) => t.key === tab)!;
  const term = q.trim().toLowerCase();
  const list = items
    .filter(current.match)
    .filter((i) => !term || `${i.trackingCode} ${i.barcode} ${i.customerName} ${i.merchantName}`.toLowerCase().includes(term))
    .sort((a, b) => (b.scannedAt ?? "").localeCompare(a.scannedAt ?? "") || a.trackingCode.localeCompare(b.trackingCode));
  // Only packages still waiting on this batch's list can be skip-scanned.
  const skippable = simulation ? items.filter((i) => i.expected && i.result === "PENDING" && !simulation.isQueued(i.orderId)) : [];

  return (
    <Card className="flex h-fit max-h-[calc(100dvh-160px)] min-h-[320px] flex-col overflow-hidden lg:sticky lg:top-20">
      <div className="border-b border-border p-2">
        <div className="grid grid-cols-3 gap-1 rounded-md bg-surface-2 p-1" role="tablist">
          {TABS.map((t) => {
            const n = items.filter(t.match).length;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  "flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-[12.5px] font-medium transition-colors",
                  tab === t.key ? "bg-surface text-fg shadow-xs" : "text-muted hover:text-fg",
                )}
              >
                {t.label}
                <span className="tabular rounded-full bg-surface-3 px-1.5 text-[11px]">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter this list…"
            aria-label="Filter items"
            className="h-8 w-full rounded-md border border-border bg-surface ps-8 pe-2 text-[12.5px] focus:border-primary focus:outline-none"
          />
        </div>
        {simulation && (
          <div className="mt-2 rounded-md border border-dashed border-warning/50 bg-warning-soft px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-warning-fg">
                <FlaskConical className="size-3.5" aria-hidden /> Demo mode: simulated scans
              </span>
              <button
                type="button"
                disabled={skippable.length === 0}
                onClick={() => simulation.simulate(skippable)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-warning/50 bg-surface px-2 text-[12px] font-medium text-fg transition-colors hover:bg-surface-3 disabled:cursor-not-allowed disabled:opacity-50"
                title="Records a simulated scan for every package still on the list"
              >
                <FastForward className="size-3.5" aria-hidden /> Skip scan for all {skippable.length}
              </button>
            </div>
            <p className="mt-1 text-[12px] text-muted">Skip scan records a normal scan tagged as simulated. Never shown in production</p>
          </div>
        )}
      </div>
      <ul className="min-h-0 flex-1 divide-y divide-border overflow-auto">
        {list.length === 0 && (
          <li className="px-4 py-10 text-center text-[12.5px] text-subtle">
            {tab === "PENDING" ? "Nothing left to scan." : tab === "SCANNED" ? `Nothing ${verbs.doneShort} yet.` : "No unexpected packages."}
          </li>
        )}
        {list.map((i) => (
          <li key={i.orderId} className="flex items-center gap-3 px-3 py-2 text-[12.5px]">
            {i.result === "SCANNED" ? (
              <CircleCheck className="size-4 shrink-0 text-success" aria-label="Scanned" />
            ) : i.result === "UNEXPECTED" ? (
              <CircleHelp className="size-4 shrink-0 text-warning" aria-label="Not on list" />
            ) : (
              <Clock className="size-4 shrink-0 text-subtle" aria-label="Waiting" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Link href={`/orders/${i.orderId}`} className="font-mono font-medium hover:text-primary">{i.trackingCode}</Link>
                <span className="truncate font-mono text-[11.5px] text-subtle">{i.barcode}</span>
              </div>
              <div className="truncate text-[12px] text-muted">
                {i.customerName} · {i.zoneName}
                {showMerchant && <> · {i.merchantName}</>}
              </div>
            </div>
            {simulation && i.expected && i.result === "PENDING" ? (
              <button
                type="button"
                disabled={simulation.isQueued(i.orderId)}
                onClick={() => simulation.simulate([i])}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-dashed border-warning/60 px-2 text-[12px] font-medium text-warning-fg transition-colors hover:bg-warning-soft disabled:cursor-not-allowed disabled:opacity-50"
                aria-label={`Skip scan for ${i.trackingCode} (simulated scan)`}
                title="Simulated scan: records this package as scanned"
              >
                <FastForward className="size-3.5" aria-hidden /> {simulation.isQueued(i.orderId) ? "Sending" : "Skip scan"}
              </button>
            ) : (
              <span className="tabular shrink-0 text-[11.5px] text-subtle">{i.scannedAt ? formatTime(i.scannedAt) : ""}</span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Review & close: shows what is still unscanned and requires a note if anything is. */
export function CloseBatchButton({ batch, canKeepWithDriver = false }: { batch: { id: string; code: string; type: Kind }; canKeepWithDriver?: boolean }) {
  const router = useAppRouter();
  const { items, progress } = useLive();
  const remaining = [...items.values()].filter((i) => i.result === "PENDING");
  const verbs = VERB[batch.type];
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const needNote = progress.pending > 0;
  const collected = progress.scanned + progress.unexpected;

  async function submit() {
    setBusy(true);
    try {
      const r = await closeBatchAction(batch.id, note, { keepWithDriver: keep });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${batch.code} closed`);
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><CheckCheck /> Review & close</Button>
      </DialogTrigger>
      <DialogContent title={verbs.closeTitle} description={`${batch.code} — this cannot be reopened.`} className="max-w-lg">
        <div className="mb-4 grid grid-cols-3 gap-2 text-center">
          {[
            { l: "Expected", v: progress.expected, c: "" },
            { l: verbs.done, v: collected, c: "text-success-fg" },
            { l: "Not scanned", v: progress.pending, c: progress.pending ? "text-danger-fg" : "" },
          ].map((s) => (
            <div key={s.l} className="rounded-md border border-border bg-surface-2 px-2 py-2.5">
              <div className={cn("tabular text-[20px] font-semibold", s.c)}>{s.v}</div>
              <div className="text-[11.5px] text-muted">{s.l}</div>
            </div>
          ))}
        </div>
        {verbs.emptyCancels && collected === 0 && (
          <p className="mb-3 rounded-md bg-warning-soft px-3 py-2 text-[12.5px] text-warning-fg">{verbs.emptyCancels}</p>
        )}
        {needNote && (
          <>
            <p className="mb-2 text-[12.5px] text-muted">{verbs.missingHelp}</p>
            <ul className="mb-3 max-h-40 divide-y divide-border overflow-auto rounded-md border border-border">
              {remaining.slice(0, 100).map((r) => (
                <li key={r.trackingCode} className="flex justify-between gap-3 px-3 py-1.5 text-[12.5px]">
                  <span className="font-mono">{r.trackingCode}</span>
                  <span className="truncate text-muted">{r.customerName}</span>
                </li>
              ))}
            </ul>
            <Label htmlFor="close-note">Note (required)</Label>
            <Textarea id="close-note" className="mt-1.5" value={note} onChange={(e) => setNote(e.target.value)} placeholder={verbs.notePlaceholder} />
            {batch.type === "RETURN_RECEIPT" && canKeepWithDriver && (
              <div className="mt-3 rounded-md border border-border bg-surface-2 px-3 py-2.5">
                <label className="flex items-start gap-2 text-[12.5px] font-medium">
                  <input type="checkbox" className="mt-0.5 size-4 accent-[var(--primary)]" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
                  The driver keeps undelivered packages until the next run (approved)
                </label>
                <p className="mt-1 ps-6 text-[12px] text-muted">Cancelled packages are never kept: if not brought back they are marked missing.</p>
              </div>
            )}
          </>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="secondary">Keep scanning</Button>
          </DialogClose>
          <Button loading={busy} disabled={needNote && note.trim().length < 3} onClick={submit} variant={needNote ? "danger" : "primary"}>
            {needNote ? `Close with ${progress.pending} not scanned` : "Close batch"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RefreshExpectedButton({ batchId }: { batchId: string }) {
  const router = useAppRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await refreshPickupAction(batchId);
          if (!r.ok) return void toast.error(r.error);
          toast.success(r.data.added ? `${r.data.added} newly registered order(s) added` : "Expected list is up to date");
          router.refresh();
        } finally {
          setBusy(false);
        }
      }}
    >
      {!busy && <RefreshCw />} Refresh expected
    </Button>
  );
}

export function ScanResultBadge({ result }: { result: keyof typeof SCAN_RESULT_META }) {
  const m = SCAN_RESULT_META[result];
  return <Badge tone={m.tone === "ok" ? "success" : m.tone === "warn" ? "warning" : "danger"}>{m.label}</Badge>;
}
