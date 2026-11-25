"use client";
// Client islands for DataTable: row navigation, bulk selection, filters, column menu.
import { withinPreview } from "@/lib/preview-path";
import { usePathname, useSearchParams } from "next/navigation";
import { useAppRouter } from "@/components/shell/use-app-router";
import { createContext, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Columns3, Loader2, Search, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuLabel, MenuTrigger } from "@/components/ui/overlays";

/* ─── URL helpers ─── */
function useUrlState() {
  const router = useAppRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const set = (updates: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v === null || v === "") p.delete(k);
      else p.set(k, v);
    }
    if (!("page" in updates)) p.delete("page");
    start(() => router.replace(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false }));
  };
  return { params, set, pending };
}

/* ─── Row navigation ─── */
export function RowLink({ href, id, children }: { href: string; id: string; children: React.ReactNode }) {
  const router = useAppRouter();
  const sel = useContext(SelectionCtx);
  return (
    <tr
      data-selected={sel?.selected.has(id) || undefined}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button,input,label")) return;
        if (e.metaKey || e.ctrlKey) window.open(withinPreview(location.pathname, href), "_blank");
        else router.push(href);
      }}
      className="cursor-pointer transition-colors duration-100 hover:bg-surface-2 data-[selected]:bg-primary-soft/50"
    >
      {children}
    </tr>
  );
}

/* ─── Selection ─── */
type Sel = { selected: Set<string>; toggle: (id: string) => void; setAll: (ids: string[], on: boolean) => void; clear: () => void };
const SelectionCtx = createContext<Sel | null>(null);

export function SelectionProvider({ children }: { children: React.ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const value = useMemo<Sel>(
    () => ({
      selected,
      toggle: (id) =>
        setSelected((s) => {
          const n = new Set(s);
          if (n.has(id)) n.delete(id);
          else n.add(id);
          return n;
        }),
      setAll: (ids, on) =>
        setSelected((s) => {
          const n = new Set(s);
          ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
          return n;
        }),
      clear: () => setSelected(new Set()),
    }),
    [selected],
  );
  return <SelectionCtx.Provider value={value}>{children}</SelectionCtx.Provider>;
}

function Checkbox({ checked, indeterminate, onChange, label }: { checked: boolean; indeterminate?: boolean; onChange: () => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = !!indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={onChange}
      className="size-4 cursor-pointer rounded border-border-strong accent-[var(--primary)]"
    />
  );
}

export function RowCheckbox({ id }: { id: string }) {
  const sel = useContext(SelectionCtx);
  if (!sel) return null;
  return <Checkbox label="Select row" checked={sel.selected.has(id)} onChange={() => sel.toggle(id)} />;
}

export function HeaderCheckbox({ ids }: { ids: string[] }) {
  const sel = useContext(SelectionCtx);
  if (!sel) return null;
  const count = ids.filter((id) => sel.selected.has(id)).length;
  return (
    <Checkbox
      label="Select all rows on this page"
      checked={count > 0 && count === ids.length}
      indeterminate={count > 0 && count < ids.length}
      onChange={() => sel.setAll(ids, count !== ids.length)}
    />
  );
}

export function useSelection() {
  return useContext(SelectionCtx);
}

/** Floating bar shown while rows are selected. Actions are passed by the page (use useSelection for ids). */
export function BulkBar({ children }: { children: React.ReactNode }) {
  const sel = useContext(SelectionCtx);
  const count = sel?.selected.size ?? 0;
  return (
    <AnimatePresence>
      {sel && count > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 16, x: "-50%" }}
          animate={{ opacity: 1, y: 0, x: "-50%" }}
          exit={{ opacity: 0, y: 16, x: "-50%" }}
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
          className="fixed bottom-6 left-1/2 z-40 flex items-center gap-3 rounded-xl border border-white/10 bg-[#0d1424] py-2 pe-2 ps-4 text-[13px] text-white shadow-lg"
        >
          <span className="tabular font-medium">{count} selected</span>
          <span className="h-4 w-px bg-white/15" />
          {children}
          <button onClick={sel.clear} className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Clear selection">
            <X className="size-4" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ─── Filters ─── */
export function SearchInput({ placeholder = "Search…", param = "q", className }: { placeholder?: string; param?: string; className?: string }) {
  const { params, set, pending } = useUrlState();
  const [value, setValue] = useState(params.get(param) ?? "");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => set({ [param]: value.trim() || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className={cn("relative w-full sm:w-72", className)}>
      {pending ? (
        <Loader2 className="absolute start-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-subtle" aria-hidden />
      ) : (
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
      )}
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 w-full rounded-md border border-border bg-surface pe-3 ps-9 text-[13px] shadow-xs transition-[border-color,box-shadow] placeholder:text-subtle hover:border-border-strong focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-[var(--ring)]"
      />
    </div>
  );
}

export function FilterSelect({
  param,
  label,
  options,
  allLabel = "All",
}: {
  param: string;
  label: string;
  options: { value: string; label: string }[];
  allLabel?: string;
}) {
  const { params, set } = useUrlState();
  const value = params.get(param) ?? "";
  return (
    <label className="relative inline-flex">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => set({ [param]: e.target.value || null })}
        className={cn(
          "h-9 appearance-none rounded-md border bg-surface pe-7 ps-3 text-[13px] shadow-xs transition-colors hover:border-border-strong focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-[var(--ring)]",
          value ? "border-primary/40 bg-primary-soft/40 font-medium text-primary-soft-fg" : "border-border text-fg",
        )}
      >
        <option value="">
          {label}: {allLabel}
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {label}: {o.label}
          </option>
        ))}
      </select>
      <svg className="pointer-events-none absolute end-2.5 top-1/2 size-3 -translate-y-1/2 text-subtle" viewBox="0 0 12 12" fill="none" aria-hidden>
        <path d="m3 4.5 3 3 3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}

export function ClearFilters({ params: keys }: { params: string[] }) {
  const { params, set } = useUrlState();
  if (!keys.some((k) => params.get(k))) return null;
  return (
    <Button variant="ghost" size="sm" onClick={() => set(Object.fromEntries(keys.map((k) => [k, null])))}>
      <X /> Clear
    </Button>
  );
}

const RANGES = [
  { v: "today", label: "Today" },
  { v: "7d", label: "7 days" },
  { v: "30d", label: "30 days" },
  { v: "90d", label: "90 days" },
];

export function DateRangeFilter({ defaultRange = "30d" }: { defaultRange?: string }) {
  const { params, set, pending } = useUrlState();
  const current = params.get("range") ?? defaultRange;
  return (
    <div className={cn("inline-flex rounded-md border border-border bg-surface p-0.5 shadow-xs transition-opacity", pending && "opacity-70")} role="group" aria-label="Date range">
      {RANGES.map((r) => (
        <button
          key={r.v}
          type="button"
          onClick={() => set({ range: r.v === defaultRange ? null : r.v })}
          aria-pressed={current === r.v}
          className={cn(
            "relative h-7 rounded px-2.5 text-[12.5px] font-medium transition-colors",
            current === r.v ? "text-fg" : "text-muted hover:text-fg",
          )}
        >
          {current === r.v && (
            <motion.span layoutId="range-pill" className="absolute inset-0 rounded bg-surface-3 ring-1 ring-border" transition={{ type: "spring", stiffness: 500, damping: 38 }} />
          )}
          <span className="relative">{r.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Two date inputs bound to URL params (YYYY-MM-DD, business-day boundaries applied server-side). */
export function DateInputsFilter({ fromParam = "from", toParam = "to", label = "Date" }: { fromParam?: string; toParam?: string; label?: string }) {
  const { params, set } = useUrlState();
  const cls = "h-9 min-w-0 flex-1 rounded-md border border-border bg-surface px-2.5 text-[13px] shadow-xs hover:border-border-strong focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-[var(--ring)] sm:flex-none";
  return (
    <div className="flex w-full items-center gap-1.5 text-[12.5px] text-muted sm:inline-flex sm:w-auto" role="group" aria-label={`${label} range`}>
      <span>{label}</span>
      <input type="date" aria-label={`${label} from`} className={cls} value={params.get(fromParam) ?? ""} onChange={(e) => set({ [fromParam]: e.target.value || null, page: null })} />
      <span aria-hidden>–</span>
      <input type="date" aria-label={`${label} to`} className={cls} value={params.get(toParam) ?? ""} onChange={(e) => set({ [toParam]: e.target.value || null, page: null })} />
    </div>
  );
}

export function ColumnToggle({ columns }: { columns: { key: string; label: string }[] }) {
  const { params, set } = useUrlState();
  const hidden = new Set((params.get("hide") ?? "").split(",").filter(Boolean));
  const toggle = (key: string) => {
    const n = new Set(hidden);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    set({ hide: [...n].join(",") || null, page: params.get("page") });
  };
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="secondary" size="md" className="hidden md:inline-flex">
          <Columns3 /> Columns
        </Button>
      </MenuTrigger>
      <MenuContent>
        <MenuLabel>Visible columns</MenuLabel>
        {columns.map((c) => (
          <DropdownMenu.CheckboxItem
            key={c.key}
            checked={!hidden.has(c.key)}
            onCheckedChange={() => toggle(c.key)}
            onSelect={(e) => e.preventDefault()}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none data-[highlighted]:bg-surface-3"
          >
            <span className="grid size-4 place-items-center rounded border border-border-strong data-[state=checked]:border-primary">
              <DropdownMenu.ItemIndicator>
                <Check className="size-3 text-primary" />
              </DropdownMenu.ItemIndicator>
            </span>
            {c.label}
          </DropdownMenu.CheckboxItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
