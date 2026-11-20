"use client";
// Scanner-first components. Keyboard-wedge scanners type the code + Enter, so the
// input stays focused at all times. No layout animation on the hot path.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleCheck, CircleHelp, ScanLine, TriangleAlert } from "lucide-react";
import { cn, formatTime } from "@/lib/utils";

export type ScanOutcome = {
  id: string;
  code: string;
  status: "ok" | "warn" | "error";
  title: string;
  detail?: string;
  href?: string;
  at: Date;
  /** Structured parts of a recorded scan, for layouts that show them separately. */
  meta?: { label: string; message: string; trackingCode?: string; customerName?: string; route?: string };
};

let audioCtx: AudioContext | null = null;
/** Short Web Audio tones — no audio files. Silently skipped if the browser blocks audio. */
export function beep(kind: ScanOutcome["status"]) {
  try {
    audioCtx ??= new AudioContext();
    const tones = kind === "ok" ? [880] : kind === "warn" ? [520, 520] : [220];
    tones.forEach((f, i) => {
      const osc = audioCtx!.createOscillator();
      const gain = audioCtx!.createGain();
      osc.frequency.value = f;
      osc.type = kind === "error" ? "square" : "sine";
      const t = audioCtx!.currentTime + i * 0.12;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.15, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (kind === "error" ? 0.25 : 0.09));
      osc.connect(gain).connect(audioCtx!.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  } catch {
    /* audio not permitted */
  }
}

export function ScanInput({ onScan, disabled, placeholder = "Scan or type a barcode, then press Enter" }: { onScan: (code: string) => void; disabled?: boolean; placeholder?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");

  // Keep focus on the input: refocus after blur unless the user moved into another field.
  useEffect(() => {
    ref.current?.focus();
    const refocus = () => {
      setTimeout(() => {
        const a = document.activeElement;
        if (!a || a === document.body) ref.current?.focus();
      }, 50);
    };
    const el = ref.current;
    el?.addEventListener("blur", refocus);
    return () => el?.removeEventListener("blur", refocus);
  }, []);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const code = value.trim();
        if (code) onScan(code);
        setValue("");
      }}
      className="relative"
    >
      <ScanLine className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-primary" aria-hidden />
      <input
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        disabled={disabled}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        inputMode="text"
        aria-label="Barcode"
        placeholder={placeholder}
        className="h-14 w-full rounded-xl border-2 border-primary/30 bg-surface pe-4 ps-12 font-mono text-[18px] tracking-wide shadow-sm transition-[border-color,box-shadow] placeholder:font-sans placeholder:text-[14px] placeholder:tracking-normal placeholder:text-subtle focus:border-primary focus:outline-none focus:ring-4 focus:ring-[var(--ring)]"
      />
    </form>
  );
}

const STYLE = {
  ok: { Icon: CircleCheck, box: "border-success/40 bg-success-soft text-success-fg", flash: "var(--success)" },
  warn: { Icon: TriangleAlert, box: "border-warning/40 bg-warning-soft text-warning-fg", flash: "var(--warning)" },
  error: { Icon: CircleHelp, box: "border-danger/40 bg-danger-soft text-danger-fg", flash: "var(--danger)" },
};

export function ScanFeedback({ outcome }: { outcome: ScanOutcome | null }) {
  if (!outcome) {
    return (
      <div className="flex h-[92px] items-center justify-center rounded-xl border border-dashed border-border-strong text-[13px] text-subtle">
        Waiting for the first scan…
      </div>
    );
  }
  const s = STYLE[outcome.status];
  return (
    <div
      key={outcome.id}
      role="status"
      aria-live="assertive"
      style={{ ["--flash" as string]: s.flash, animation: "scan-flash 500ms ease-out" }}
      className={cn("flex h-[92px] items-center gap-4 rounded-xl border px-5", s.box)}
    >
      <s.Icon className="size-8 shrink-0" strokeWidth={2} aria-hidden />
      <div className="min-w-0">
        <div className="truncate text-[16px] font-semibold">{outcome.title}</div>
        <div className="truncate font-mono text-[13px] opacity-80">{outcome.code}</div>
        {outcome.detail && <div className="truncate text-[12.5px] opacity-90">{outcome.detail}</div>}
      </div>
    </div>
  );
}

export function RecentScans({ items }: { items: ScanOutcome[] }) {
  if (items.length === 0) return <p className="px-4 py-6 text-center text-[12.5px] text-subtle">No scans yet in this session.</p>;
  return (
    <ul className="divide-y divide-border">
      {items.map((s) => {
        const st = STYLE[s.status];
        const body = (
          <div className="flex items-center gap-3 px-4 py-2.5">
            <st.Icon className={cn("size-4 shrink-0", s.status === "ok" ? "text-success" : s.status === "warn" ? "text-warning" : "text-danger")} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-[12.5px]">{s.code}</span>
              <span className="block truncate text-[12px] text-muted">{s.title}</span>
            </span>
            <time className="tabular text-[11.5px] text-subtle">{formatTime(s.at)}</time>
          </div>
        );
        return <li key={s.id}>{s.href ? <Link href={s.href} className="block hover:bg-surface-2">{body}</Link> : body}</li>;
      })}
    </ul>
  );
}

/** Session state for a scan station; the page supplies the resolver (server action). */
export function useScanSession(resolve: (code: string) => Promise<Omit<ScanOutcome, "id" | "at" | "code">>) {
  const [items, setItems] = useState<ScanOutcome[]>([]);
  const [busy, setBusy] = useState(false);
  const scan = useCallback(
    async (code: string) => {
      setBusy(true);
      try {
        const r = await resolve(code);
        const outcome: ScanOutcome = { ...r, code, id: crypto.randomUUID(), at: new Date() };
        beep(outcome.status);
        setItems((prev) => [outcome, ...prev].slice(0, 50));
      } catch {
        const outcome: ScanOutcome = { code, id: crypto.randomUUID(), at: new Date(), status: "error", title: "Lookup failed — check connection" };
        beep("error");
        setItems((prev) => [outcome, ...prev].slice(0, 50));
      } finally {
        setBusy(false);
      }
    },
    [resolve],
  );
  return { items, latest: items[0] ?? null, scan, busy };
}
