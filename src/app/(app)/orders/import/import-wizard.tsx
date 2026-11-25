"use client";

import { useRef, useState, useTransition } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { CircleCheck, Download, FileSpreadsheet, TriangleAlert, Upload, X } from "lucide-react";
import { toast } from "sonner";
import type { ImportPreview } from "@/server/modules/orders/import";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader, Label } from "@/components/ui/primitives";
import { SearchSelect } from "@/components/ui/search-select";
import { commitImportAction, previewImportAction } from "./actions";

function newKey() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function ImportWizard({ merchants }: { merchants: { id: string; name: string; code: string }[] }) {
  const router = useAppRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [merchantId, setMerchantId] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [filter, setFilter] = useState<"all" | "errors">("all");
  const [key, setKey] = useState(newKey);
  const [drag, setDrag] = useState(false);
  const [pending, start] = useTransition();

  const form = () => {
    const f = new FormData();
    f.set("file", file!);
    f.set("merchantId", merchantId);
    f.set("key", key);
    return f;
  };

  function choose(f: File | undefined) {
    if (!f) return;
    setFile(f);
    setPreview(null);
    setKey(newKey());
  }

  function runPreview() {
    start(async () => {
      const r = await previewImportAction(form());
      if (!r.ok) return void toast.error(r.error);
      setPreview(r.data);
      setFilter(r.data.invalid ? "errors" : "all");
    });
  }

  function commit() {
    start(async () => {
      const r = await commitImportAction(form());
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${r.data.created} order(s) imported${r.data.skipped ? `, ${r.data.skipped} row(s) skipped` : ""}`);
      router.push("/orders?sort=created:desc");
    });
  }

  const rows = preview ? (filter === "errors" ? preview.rows.filter((r) => r.errors.length) : preview.rows) : [];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="1 · Choose the file"
          description="CSV or Excel (.xlsx), first row = column headers, up to 1,000 rows and 2 MB."
          action={
            <Button asChild variant="ghost" size="sm">
              <a href="/orders/import/template" download><Download /> Template</a>
            </Button>
          }
        />
        <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_280px]">
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              choose(e.dataTransfer.files[0]);
            }}
            className={cn(
              "flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors",
              drag ? "border-primary bg-primary-soft/40" : "border-border-strong hover:border-primary/60 hover:bg-surface-2",
            )}
          >
            {file ? <FileSpreadsheet className="size-7 text-primary" /> : <Upload className="size-7 text-subtle" />}
            <span className="text-[13.5px] font-medium">{file ? file.name : "Drop a file here or click to browse"}</span>
            <span className="text-[12px] text-muted">{file ? `${(file.size / 1024).toFixed(0)} KB` : ".csv or .xlsx"}</span>
          </button>
          <input ref={input} type="file" accept=".csv,.xlsx,.txt" className="hidden" onChange={(e) => choose(e.target.files?.[0])} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="imp-merchant">Default merchant</Label>
            <SearchSelect id="imp-merchant" value={merchantId} onChange={(v) => { setMerchantId(v); setPreview(null); }} placeholder="From a “Merchant” column" options={merchants.map((m) => ({ value: m.id, label: m.name, hint: m.code }))} />
            <p className="text-[12px] text-muted">Used for rows without a Merchant column value.</p>
            {merchantId && (
              <button type="button" className="inline-flex w-fit items-center gap-1 text-[12px] text-muted hover:text-fg" onClick={() => setMerchantId("")}>
                <X className="size-3" /> Clear
              </button>
            )}
            <Button className="mt-auto" disabled={!file} loading={pending && !preview} onClick={runPreview}>Preview & validate</Button>
          </div>
        </div>
      </Card>

      {preview && (
        <Card className="overflow-hidden">
          <CardHeader
            title="2 · Review"
            description="Nothing is saved yet. Valid rows are imported; rows with errors are skipped."
            action={
              <div className="flex gap-2">
                <Badge tone="success"><CircleCheck /> {preview.valid} valid</Badge>
                {preview.invalid > 0 && <Badge tone="danger"><TriangleAlert /> {preview.invalid} with errors</Badge>}
              </div>
            }
          />
          <div className="space-y-2 border-b border-border px-4 py-3 text-[12.5px]">
            <div className="flex flex-wrap gap-1.5">
              <span className="text-muted">Columns recognised:</span>
              {Object.entries(preview.mapping).map(([f, h]) => (
                <Badge key={f} tone="neutral">{h} → {f}</Badge>
              ))}
            </div>
            {preview.unmapped.length > 0 && <div className="text-muted">Ignored columns: {preview.unmapped.join(", ")}</div>}
            {preview.missingRequired.length > 0 && <div className="font-medium text-danger-fg">Missing required columns: {preview.missingRequired.join(", ")}</div>}
          </div>
          <div className="flex items-center gap-1 px-4 pt-3">
            {(["all", "errors"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} className={cn("rounded-md px-2.5 py-1 text-[12.5px] font-medium", filter === f ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}>
                {f === "all" ? `All rows (${preview.rows.length})` : `Errors (${preview.invalid})`}
              </button>
            ))}
          </div>
          <div className="max-h-[480px] overflow-auto p-4 pt-2">
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-surface text-start text-muted">
                <tr className="border-b border-border">
                  {["Line", "Merchant", "Barcode", "Recipient", "Phone", "Area", "COD", "Result"].map((h) => (
                    <th key={h} className="px-2 py-2 text-start font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.slice(0, 300).map((r) => (
                  <tr key={r.line} className={r.errors.length ? "bg-danger-soft/30" : undefined}>
                    <td className="tabular px-2 py-1.5 text-subtle">{r.line}</td>
                    <td className="px-2 py-1.5">{r.ready?.merchantName ?? r.values.merchant ?? "—"}</td>
                    <td className="px-2 py-1.5 font-mono">{r.values.barcode}</td>
                    <td className="px-2 py-1.5">{r.values.customerName}</td>
                    <td className="px-2 py-1.5">{r.ready?.phone ?? r.values.phone}</td>
                    <td className="px-2 py-1.5">{r.ready?.zoneName ?? r.values.zone}</td>
                    <td className="tabular px-2 py-1.5">{r.ready ? `${r.ready.cod} ${r.ready.currency}` : r.values.codAmount}</td>
                    <td className="px-2 py-1.5">
                      {r.errors.length ? (
                        <span className="text-danger-fg">{r.errors.join("; ")}</span>
                      ) : (
                        <span className="text-success-fg">
                          Ready · fee {r.ready?.fee}
                          {r.warnings.length > 0 && <span className="text-warning-fg"> · {r.warnings.join("; ")}</span>}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 300 && <p className="pt-2 text-center text-[12px] text-subtle">Showing the first 300 rows.</p>}
          </div>
          <div className="flex flex-col gap-2 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[12.5px] text-muted">The file is validated again on import; barcodes registered meanwhile are rejected.</span>
            <Button disabled={!preview.valid} loading={pending} onClick={commit}>
              Import {preview.valid} order{preview.valid === 1 ? "" : "s"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
