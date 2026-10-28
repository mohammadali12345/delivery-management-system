"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { CircleCheck, Info, Loader2, Phone, ReceiptText, RotateCcw, TriangleAlert } from "lucide-react";
import { formatMoney, Money } from "@/domain/money";
import { tryNormalizePhone } from "@/domain/phone";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, Input, Kbd, Select, Textarea } from "@/components/ui/primitives";
import { SearchSelect } from "@/components/ui/search-select";
import { FormField } from "@/components/app/form";
import type { FieldErrors } from "@/server/modules/orders/service";
import { barcodeStatusAction, createOrderAction, previewFeeAction } from "../actions";

type Merchant = { id: string; name: string; code: string; defaultCurrency: "USD" | "LBP" };
type Zone = { id: string; name: string; region: string };
type Fee = { amount: string; source: string } | null;

const STICKY_KEY = "dms.orderForm.sticky";
const EMPTY = { barcode: "", externalRef: "", customerName: "", phone: "", phoneAlt: "", address: "", city: "", codAmount: "", feeOverride: "", notes: "" };
const FEE_SOURCE: Record<string, string> = {
  OVERRIDE: "manual override",
  MERCHANT_ZONE: "merchant + area rule",
  MERCHANT: "merchant rule",
  ZONE: "area rule",
  GLOBAL: "default rule",
};

function readSticky(merchants: Merchant[], zones: Zone[]) {
  const fallback = { merchantId: "", zoneId: "", currency: "USD" as "USD" | "LBP" };
  try {
    const s = JSON.parse(localStorage.getItem(STICKY_KEY) ?? "{}");
    return {
      merchantId: merchants.some((m) => m.id === s.merchantId) ? (s.merchantId as string) : "",
      zoneId: zones.some((z) => z.id === s.zoneId) ? (s.zoneId as string) : "",
      currency: s.currency === "LBP" ? ("LBP" as const) : ("USD" as const),
    };
  } catch {
    return fallback;
  }
}

export function OrderForm({ merchants, zones, canOverrideFee }: { merchants: Merchant[]; zones: Zone[]; canOverrideFee: boolean }) {
  // This component renders client-side only (see order-form-client.tsx), so the
  // sticky merchant / area / currency can be read synchronously from storage.
  const [sticky] = useState(() => readSticky(merchants, zones));
  const [merchantId, setMerchantId] = useState(sticky.merchantId);
  const [zoneId, setZoneId] = useState(sticky.zoneId);
  const [currency, setCurrency] = useState<"USD" | "LBP">(sticky.currency);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [feeResult, setFeeResult] = useState<{ key: string; fee: Fee } | null>(null);
  const [barcodeInfo, setBarcodeInfo] = useState<{ takenHere: boolean; existingTracking?: string; elsewhere: number } | null>(null);
  const [created, setCreated] = useState<{ id: string; trackingCode: string; name: string; cod: string }[]>([]);
  const [pending, start] = useTransition();
  const barcodeRef = useRef<HTMLInputElement>(null);
  const merchantRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (sticky.merchantId ? barcodeRef : merchantRef).current?.focus();
  }, [sticky.merchantId]);

  useEffect(() => {
    try {
      localStorage.setItem(STICKY_KEY, JSON.stringify({ merchantId, zoneId, currency }));
    } catch {}
  }, [merchantId, zoneId, currency]);

  // Fee preview, keyed by its inputs: a stale response can never be shown for new inputs.
  const feeKey = merchantId && zoneId ? `${merchantId}|${zoneId}|${currency}` : null;
  useEffect(() => {
    if (!feeKey) return;
    let cancelled = false;
    previewFeeAction({ merchantId, zoneId, currency }).then((fee) => {
      if (!cancelled) setFeeResult({ key: feeKey, fee });
    });
    return () => {
      cancelled = true;
    };
  }, [feeKey, merchantId, zoneId, currency]);
  const feeLoading = !!feeKey && feeResult?.key !== feeKey;
  const fee = feeKey && feeResult?.key === feeKey ? feeResult.fee : null;

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF((s) => ({ ...s, [k]: e.target.value }));
    if (errors[k]) setErrors((er) => ({ ...er, [k]: undefined }));
  };

  const checkBarcode = async () => {
    if (!merchantId || !f.barcode.trim()) return setBarcodeInfo(null);
    setBarcodeInfo(await barcodeStatusAction(merchantId, f.barcode));
  };

  const clear = useCallback(() => {
    setF(EMPTY);
    setErrors({});
    setBarcodeInfo(null);
    barcodeRef.current?.focus();
  }, []);

  const submit = useCallback(() => {
    start(async () => {
      const r = await createOrderAction({ ...f, merchantId, zoneId, currency });
      if (!r.ok) {
        setErrors(r.errors);
        const first = Object.keys(r.errors)[0];
        if (first) document.querySelector<HTMLElement>(`[data-field="${first}"] input, [data-field="${first}"] textarea`)?.focus();
        toast.error("Order not saved", { description: Object.values(r.errors)[0] });
        return;
      }
      toast.success(`${r.data.trackingCode} registered`, { description: `${f.customerName} · ${formatMoney(f.codAmount.replace(/,/g, "") || "0", currency)}` });
      setCreated((c) => [{ id: r.data.id, trackingCode: r.data.trackingCode, name: f.customerName, cod: formatMoney(f.codAmount.replace(/,/g, "") || "0", currency) }, ...c].slice(0, 12));
      clear();
    });
  }, [f, merchantId, zoneId, currency, clear]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        submit();
      } else if (e.key === "Escape" && !(e.target as HTMLElement).closest("[role=combobox]")) {
        clear();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [submit, clear]);

  const phonePreview = f.phone ? tryNormalizePhone(f.phone) : null;
  let codPreview: Money | null = null;
  try {
    codPreview = f.codAmount ? Money.parse(f.codAmount, currency) : null;
  } catch {}
  const effectiveFee = f.feeOverride && canOverrideFee ? f.feeOverride : fee?.amount;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="p-0">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="divide-y divide-border"
        >
          <fieldset className="grid gap-4 p-5 sm:grid-cols-2">
            <legend className="sr-only">Merchant and package</legend>
            <FormField label="Merchant" required error={errors.merchantId}>
              {(p) => (
                <SearchSelect
                  id={p.id}
                  inputRef={merchantRef}
                  invalid={!!p["aria-invalid"]}
                  describedBy={p["aria-describedby"]}
                  value={merchantId}
                  onChange={(v) => {
                    setMerchantId(v);
                    const m = merchants.find((x) => x.id === v);
                    if (m) setCurrency(m.defaultCurrency);
                    // Move focus synchronously: a scanner gun types immediately after the pick.
                    barcodeRef.current?.focus();
                  }}
                  options={merchants.map((m) => ({ value: m.id, label: m.name, hint: m.code }))}
                  placeholder="Search merchant…"
                />
              )}
            </FormField>
            <div data-field="barcode">
              <FormField
                label="Barcode"
                required
                error={errors.barcode ?? (barcodeInfo?.takenHere ? `Already registered (${barcodeInfo.existingTracking})` : undefined)}
                hint={barcodeInfo && !barcodeInfo.takenHere && barcodeInfo.elsewhere > 0 ? `Also used by ${barcodeInfo.elsewhere} other merchant(s) — allowed, scans are merchant-scoped` : "Scan the invoice barcode or type it"}
              >
                {(p) => <Input {...p} ref={barcodeRef} value={f.barcode} onChange={set("barcode")} onBlur={checkBarcode} className="font-mono" autoComplete="off" spellCheck={false} />}
              </FormField>
            </div>
            <div data-field="externalRef">
              <FormField label="Merchant reference" hint="Optional order number from the merchant">
                {(p) => <Input {...p} value={f.externalRef} onChange={set("externalRef")} autoComplete="off" />}
              </FormField>
            </div>
            <FormField label="Currency" required>
              {(p) => (
                <Select {...p} value={currency} onChange={(e) => setCurrency(e.target.value as "USD" | "LBP")}>
                  <option value="USD">USD — US dollar</option>
                  <option value="LBP">LBP — Lebanese pound</option>
                </Select>
              )}
            </FormField>
          </fieldset>

          <fieldset className="grid gap-4 p-5 sm:grid-cols-2">
            <legend className="sr-only">Recipient</legend>
            <div data-field="customerName">
              <FormField label="Recipient name" required error={errors.customerName}>
                {(p) => <Input {...p} value={f.customerName} onChange={set("customerName")} autoComplete="off" />}
              </FormField>
            </div>
            <div data-field="phone">
              <FormField
                label="Phone"
                required
                error={errors.phone}
                hint={phonePreview ? <span className="inline-flex items-center gap-1 text-success-fg"><Phone className="size-3" /> {phonePreview.display}{phonePreview.country !== "LB" && " (international)"}</span> : "Lebanese numbers like 03 123 456 or 70 123 456"}
              >
                {(p) => <Input {...p} value={f.phone} onChange={set("phone")} inputMode="tel" autoComplete="off" />}
              </FormField>
            </div>
            <div data-field="address" className="sm:col-span-2">
              <FormField label="Delivery address" required error={errors.address}>
                {(p) => <Input {...p} value={f.address} onChange={set("address")} autoComplete="off" placeholder="Street, building, floor, landmark" />}
              </FormField>
            </div>
            <FormField label="Area" required error={errors.zoneId}>
              {(p) => (
                <SearchSelect
                  id={p.id}
                  invalid={!!p["aria-invalid"]}
                  value={zoneId}
                  onChange={setZoneId}
                  options={zones.map((z) => ({ value: z.id, label: z.name, hint: z.region }))}
                  placeholder="Search area…"
                />
              )}
            </FormField>
            <div data-field="city">
              <FormField label="City / village" hint="Optional">
                {(p) => <Input {...p} value={f.city} onChange={set("city")} autoComplete="off" />}
              </FormField>
            </div>
            <div data-field="phoneAlt">
              <FormField label="Secondary phone" error={errors.phoneAlt} hint="Optional">
                {(p) => <Input {...p} value={f.phoneAlt} onChange={set("phoneAlt")} inputMode="tel" autoComplete="off" />}
              </FormField>
            </div>
          </fieldset>

          <fieldset className="grid gap-4 p-5 sm:grid-cols-2">
            <legend className="sr-only">Amounts</legend>
            <div data-field="codAmount">
              <FormField label={`COD amount (${currency})`} required error={errors.codAmount} hint="Total to collect from the recipient">
                {(p) => <Input {...p} value={f.codAmount} onChange={set("codAmount")} inputMode="decimal" autoComplete="off" className="tabular text-end font-medium" placeholder={currency === "USD" ? "0.00" : "0"} />}
              </FormField>
            </div>
            <div data-field="feeOverride">
              <FormField
                label="Delivery fee"
                error={errors.feeOverride}
                hint={canOverrideFee ? "Leave empty to use the configured rule" : "Resolved from the fee rules — only managers can override"}
              >
                {(p) => (
                  <Input
                    {...p}
                    value={f.feeOverride}
                    onChange={set("feeOverride")}
                    disabled={!canOverrideFee}
                    inputMode="decimal"
                    className="tabular text-end"
                    placeholder={fee ? formatMoney(fee.amount, currency) : "—"}
                  />
                )}
              </FormField>
            </div>
            <div data-field="notes" className="sm:col-span-2">
              <FormField label="Notes" hint="Delivery instructions, fragile items, preferred time…">
                {(p) => <Textarea {...p} value={f.notes} onChange={set("notes")} rows={2} />}
              </FormField>
            </div>
          </fieldset>

          <div className="flex flex-col-reverse items-stretch justify-between gap-3 bg-surface-2/60 px-5 py-3.5 sm:flex-row sm:items-center">
            <Button type="button" variant="ghost" onClick={clear}>
              <RotateCcw /> Clear
            </Button>
            <Button type="submit" loading={pending} className="sm:min-w-44">
              Save & add next <Kbd className="ms-1 border-white/25 bg-white/10 text-white/80">Ctrl ↵</Kbd>
            </Button>
          </div>
        </form>
      </Card>

      <aside className="space-y-4">
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-3 text-[13.5px] font-semibold">Summary</div>
          <dl className="space-y-2.5 px-4 py-3.5 text-[13px]">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">COD to collect</dt>
              <dd className="tabular font-medium">{codPreview ? codPreview.format() : "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Delivery fee</dt>
              <dd className="tabular font-medium">
                {feeLoading ? <Loader2 className="size-3.5 animate-spin text-subtle" /> : effectiveFee ? formatMoney(effectiveFee.replace(/,/g, ""), currency) : "—"}
              </dd>
            </div>
            <div className="text-[11.5px] text-subtle">
              {f.feeOverride && canOverrideFee ? FEE_SOURCE.OVERRIDE : fee ? `From ${FEE_SOURCE[fee.source]}` : merchantId && zoneId && !feeLoading ? (
                <span className="inline-flex items-center gap-1 text-warning-fg"><TriangleAlert className="size-3" /> No {currency} fee rule configured</span>
              ) : "Choose merchant and area"}
            </div>
          </dl>
          <div className="flex gap-2 border-t border-border bg-surface-2/60 px-4 py-2.5 text-[11.5px] text-muted">
            <Info className="mt-px size-3.5 shrink-0" />
            The fee is snapshotted on the order. Changing fee rules later never alters this order.
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <span className="text-[13.5px] font-semibold">This session</span>
            <span className="tabular text-[12px] text-muted">{created.length} saved</span>
          </div>
          {created.length === 0 ? (
            <div className="flex flex-col items-center px-4 py-8 text-center text-[12.5px] text-subtle">
              <ReceiptText className="mb-2 size-5" />
              Orders you save appear here.
            </div>
          ) : (
            <ul className="max-h-80 divide-y divide-border overflow-auto">
              <AnimatePresence initial={false}>
                {created.map((c) => (
                  <motion.li key={c.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="overflow-hidden">
                    <Link href={`/orders/${c.id}`} className={cn("flex items-center gap-2.5 px-4 py-2 hover:bg-surface-2")}>
                      <CircleCheck className="size-4 shrink-0 text-success" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-mono text-[12px] font-medium">{c.trackingCode}</span>
                        <span className="block truncate text-[12px] text-muted">{c.name}</span>
                      </span>
                      <span className="tabular text-[12px]">{c.cod}</span>
                    </Link>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </Card>
      </aside>
    </div>
  );
}
