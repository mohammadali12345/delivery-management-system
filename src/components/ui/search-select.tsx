"use client";
// Keyboard-first searchable select (combobox). Type to filter, ↑/↓ to move, Enter to pick.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type Option = { value: string; label: string; hint?: string };

export function SearchSelect({
  id,
  options,
  value,
  onChange,
  placeholder = "Select…",
  invalid,
  inputRef,
  describedBy,
}: {
  id?: string;
  options: Option[];
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  invalid?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  describedBy?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(q)) : options;
  }, [options, query]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (o: Option) => {
    onChange(o.value);
    setQuery("");
    setOpen(false);
  };

  return (
    <div ref={wrap} className="relative">
      <input
        id={id}
        ref={inputRef}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        value={open ? query : (selected?.label ?? "")}
        placeholder={selected ? selected.label : placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery("");
          setActive(Math.max(0, options.findIndex((o) => o.value === value)));
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(filtered.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && open && filtered[active]) {
            e.preventDefault();
            pick(filtered[active]!);
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          } else if (e.key === "Tab" && open && query && filtered[active]) {
            pick(filtered[active]!);
          }
        }}
        className={cn(
          "h-9 w-full rounded-md border border-border bg-surface pe-8 ps-3 text-[13.5px] shadow-xs transition-[border-color,box-shadow] placeholder:text-fg hover:border-border-strong focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-[var(--ring)] focus:placeholder:text-subtle",
          !selected && "placeholder:text-subtle",
          invalid && "border-danger",
        )}
      />
      <ChevronsUpDown className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="anim-pop scrollbar-thin absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-surface p-1 shadow-md"
          data-state="open"
        >
          {filtered.length === 0 && <li className="px-2 py-2 text-[13px] text-subtle">No matches</li>}
          {filtered.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px]", i === active && "bg-surface-3")}
            >
              <Check className={cn("size-3.5 shrink-0 text-primary", o.value !== value && "invisible")} />
              <span className="truncate">{o.label}</span>
              {o.hint && <span className="ms-auto shrink-0 text-[11.5px] text-subtle">{o.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
