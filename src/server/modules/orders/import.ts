// Bulk order import from CSV / XLSX. The file is parsed and validated on the server
// twice: once for the preview and again on commit (the client's preview is never
// trusted). Valid rows are created in one transaction with source IMPORT; invalid
// rows are skipped and reported. An idempotency key makes a double submit harmless.
import "server-only";
import { createHash } from "node:crypto";
import { readSheet } from "read-excel-file/node";
import type { Currency } from "@/generated/prisma/enums";
import { InvalidAmountError, Money } from "@/domain/money";
import { tryNormalizePhone } from "@/domain/phone";
import { resolveFee } from "@/domain/fees";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { parseCsv } from "@/lib/csv";
import { BARCODE_RE } from "./schemas";
import { activeFeeRules } from "./service";

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 1000;

export const IMPORT_FIELDS = {
  merchant: { label: "Merchant", aliases: ["merchant", "merchantcode", "store", "shop", "التاجر"] },
  barcode: { label: "Barcode", aliases: ["barcode", "code", "invoice", "invoiceno", "invoicenumber", "invoicebarcode", "باركود"] },
  externalRef: { label: "Merchant reference", aliases: ["ref", "reference", "orderno", "ordernumber", "externalref", "orderid"] },
  customerName: { label: "Recipient", aliases: ["name", "customer", "customername", "recipient", "recipientname", "client", "الاسم"] },
  phone: { label: "Phone", aliases: ["phone", "mobile", "tel", "telephone", "phone1", "phonenumber", "الهاتف"] },
  phoneAlt: { label: "Secondary phone", aliases: ["phone2", "mobile2", "altphone", "secondaryphone", "otherphone"] },
  address: { label: "Address", aliases: ["address", "addr", "street", "deliveryaddress", "العنوان"] },
  zone: { label: "Area", aliases: ["area", "zone", "region", "district", "المنطقة"] },
  city: { label: "City / village", aliases: ["city", "village", "town"] },
  codAmount: { label: "COD", aliases: ["cod", "amount", "total", "price", "codamount", "collect", "المبلغ"] },
  currency: { label: "Currency", aliases: ["currency", "cur", "curr"] },
  notes: { label: "Notes", aliases: ["notes", "note", "remarks", "comment", "comments"] },
} as const;
export type ImportField = keyof typeof IMPORT_FIELDS;

export class ImportFileError extends Error {}

const norm = (h: string) => h.toLowerCase().replace(/[\s_\-./#()]/g, "");

/** Reads the first sheet (XLSX) or the CSV text into rows of strings. */
export async function readRows(fileName: string, bytes: Buffer): Promise<string[][]> {
  if (bytes.byteLength > IMPORT_MAX_BYTES) throw new ImportFileError("File is larger than 2 MB");
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xlsx")) {
    let sheet;
    try {
      sheet = await readSheet(bytes);
    } catch {
      throw new ImportFileError("Could not read this Excel file — save it as .xlsx or CSV and try again");
    }
    return sheet
      .map((r) => r.map((c) => (c === null || c === undefined ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c))))
      .filter((r) => r.some((v) => v.trim() !== ""));
  }
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) return parseCsv(bytes.toString("utf8"));
  throw new ImportFileError("Upload a .csv or .xlsx file (old .xls files must be re-saved as .xlsx)");
}

export function mapHeaders(header: string[]) {
  const mapping: Partial<Record<ImportField, number>> = {};
  const unmapped: string[] = [];
  header.forEach((h, i) => {
    const key = (Object.keys(IMPORT_FIELDS) as ImportField[]).find((f) => (IMPORT_FIELDS[f].aliases as readonly string[]).includes(norm(h)));
    if (key && mapping[key] === undefined) mapping[key] = i;
    else if (h.trim()) unmapped.push(h.trim());
  });
  return { mapping, unmapped };
}

export type ImportRow = {
  line: number;
  values: Partial<Record<ImportField, string>>;
  errors: string[];
  warnings: string[];
  /** Normalised data, present only when the row is valid. */
  ready?: {
    merchantId: string; merchantName: string; barcode: string; externalRef: string | null; customerName: string; phone: string;
    phoneAlt: string | null; address: string; zoneId: string; zoneName: string; city: string | null; notes: string | null;
    cod: string; currency: Currency; fee: string; feeRuleId: string | null; feeSource: string;
  };
};

export type ImportPreview = {
  fileName: string;
  mapping: Partial<Record<ImportField, string>>;
  missingRequired: string[];
  unmapped: string[];
  rows: ImportRow[];
  valid: number;
  invalid: number;
};

export async function previewImport(actor: Actor, p: { fileName: string; bytes: Buffer; merchantId?: string | null }): Promise<ImportPreview> {
  authorize(actor, "orders.create");
  const all = await readRows(p.fileName, p.bytes);
  if (all.length < 2) throw new ImportFileError("The file has no data rows (the first row must be the column headers)");
  if (all.length - 1 > IMPORT_MAX_ROWS) throw new ImportFileError(`At most ${IMPORT_MAX_ROWS} rows per import — split the file`);
  const [header, ...body] = all;
  const { mapping, unmapped } = mapHeaders(header!);

  const required: ImportField[] = ["barcode", "customerName", "phone", "address", "zone", "codAmount"];
  const missingRequired: string[] = required.filter((f) => mapping[f] === undefined).map((f) => IMPORT_FIELDS[f].label);
  if (mapping.merchant === undefined && !p.merchantId) missingRequired.unshift("Merchant (column or default)");

  const [merchants, zones, rules] = await Promise.all([
    db.merchant.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true, code: true, defaultCurrency: true } }),
    db.zone.findMany({ where: { isActive: true }, select: { id: true, name: true, nameAr: true } }),
    activeFeeRules(),
  ]);
  const defaultMerchant = p.merchantId ? merchants.find((m) => m.id === p.merchantId) : undefined;
  if (p.merchantId && !defaultMerchant) throw new ImportFileError("The selected merchant is not active");
  const findMerchant = (v: string) => {
    const t = v.trim().toLowerCase();
    return merchants.find((m) => m.code.toLowerCase() === t || m.name.toLowerCase() === t);
  };
  const findZone = (v: string) => {
    const t = v.trim().toLowerCase();
    return zones.find((z) => z.name.toLowerCase() === t || z.nameAr === v.trim());
  };

  const rows: ImportRow[] = body.map((r, i) => {
    const values: ImportRow["values"] = {};
    for (const [f, idx] of Object.entries(mapping) as [ImportField, number][]) values[f] = (r[idx] ?? "").trim();
    return { line: i + 2, values, errors: [], warnings: [] };
  });

  // Existing barcodes, one query.
  const codes = [...new Set(rows.map((r) => r.values.barcode).filter(Boolean))] as string[];
  const existing = codes.length ? await db.order.findMany({ where: { barcode: { in: codes } }, select: { barcode: true, merchantId: true, trackingCode: true } }) : [];
  const seen = new Map<string, number>();

  for (const row of rows) {
    if (missingRequired.length) {
      row.errors.push("Required columns are missing");
      continue;
    }
    const v = row.values;
    const merchant = v.merchant ? findMerchant(v.merchant) : defaultMerchant;
    if (!merchant) row.errors.push(v.merchant ? `Unknown merchant "${v.merchant}"` : "No merchant");
    const zone = v.zone ? findZone(v.zone) : undefined;
    if (!zone) row.errors.push(v.zone ? `Unknown area "${v.zone}"` : "Area is required");
    const barcode = v.barcode ?? "";
    if (!BARCODE_RE.test(barcode)) row.errors.push("Barcode must be 3–64 characters: letters, digits, - _ . # /");
    if (!v.customerName || v.customerName.length < 2) row.errors.push("Recipient name is required");
    if (!v.address || v.address.length < 4) row.errors.push("Address is required");
    const phone = v.phone ? tryNormalizePhone(v.phone) : null;
    if (!phone) row.errors.push(v.phone ? `Invalid phone "${v.phone}"` : "Phone is required");
    const phoneAlt = v.phoneAlt ? tryNormalizePhone(v.phoneAlt) : null;
    if (v.phoneAlt && !phoneAlt) row.warnings.push("Secondary phone ignored (invalid)");

    const curRaw = (v.currency ?? "").toUpperCase().replace("$", "USD").replace("LL", "LBP").replace("L.L.", "LBP");
    const currency: Currency | null = curRaw === "USD" || curRaw === "LBP" ? curRaw : !curRaw ? (merchant?.defaultCurrency ?? "USD") : null;
    if (!currency) row.errors.push(`Unknown currency "${v.currency}" (use USD or LBP)`);
    let cod: Money | null = null;
    if (currency) {
      try {
        cod = Money.parse(v.codAmount ?? "", currency);
      } catch (e) {
        if (!(e instanceof InvalidAmountError)) throw e;
        row.errors.push(`COD: ${e.message}`);
      }
    }

    if (merchant && barcode) {
      const key = `${merchant.id}|${barcode}`;
      if (seen.has(key)) row.errors.push(`Duplicate of line ${seen.get(key)} in this file`);
      else seen.set(key, row.line);
      const dup = existing.find((e) => e.merchantId === merchant.id && e.barcode === barcode);
      if (dup) row.errors.push(`Already registered (${dup.trackingCode})`);
      else if (existing.some((e) => e.barcode === barcode)) row.warnings.push("Another merchant uses the same barcode");
    }

    const fee = merchant && zone && currency ? resolveFee(rules, { merchantId: merchant.id, zoneId: zone.id, currency }) : null;
    if (merchant && zone && currency && !fee) row.errors.push(`No delivery-fee rule for ${currency}`);

    if (!row.errors.length && merchant && zone && phone && cod && currency && fee) {
      row.ready = {
        merchantId: merchant.id, merchantName: merchant.name, barcode, externalRef: v.externalRef || null, customerName: v.customerName!,
        phone: phone.e164, phoneAlt: phoneAlt?.e164 ?? null, address: v.address!, zoneId: zone.id, zoneName: zone.name, city: v.city || null,
        notes: v.notes || null, cod: cod.toStorage(), currency, fee: Money.of(fee.amount, currency).toStorage(), feeRuleId: fee.ruleId, feeSource: fee.source,
      };
    }
  }

  const valid = rows.filter((r) => r.ready).length;
  return {
    fileName: p.fileName,
    mapping: Object.fromEntries(Object.entries(mapping).map(([f, i]) => [f, header![i]!])),
    missingRequired,
    unmapped,
    rows,
    valid,
    invalid: rows.length - valid,
  };
}

export async function commitImport(actor: Actor, p: { fileName: string; bytes: Buffer; merchantId?: string | null; idempotencyKey: string }) {
  authorize(actor, "orders.create");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(p.idempotencyKey)) throw new ImportFileError("Invalid import key");
  const key = `${actor.id}:${p.idempotencyKey}:${createHash("sha256").update(p.bytes).digest("hex").slice(0, 16)}`;
  const prior = await db.orderImport.findUnique({ where: { idempotencyKey: key } });
  if (prior) return { importId: prior.id, created: prior.createdCount, skipped: prior.rowCount - prior.createdCount, replay: true };

  const preview = await previewImport(actor, p);
  const ready = preview.rows.filter((r) => r.ready).map((r) => r.ready!);
  if (!ready.length) throw new ImportFileError("No valid rows to import");

  try {
    const result = await db.$transaction(
      async (tx) => {
        const imp = await tx.orderImport.create({
          data: { idempotencyKey: key, fileName: p.fileName.slice(0, 200), merchantId: p.merchantId || null, rowCount: preview.rows.length, createdCount: ready.length, createdById: actor.id },
        });
        const seqs = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('order_tracking_seq') AS n FROM generate_series(1, ${ready.length})`;
        for (const [i, r] of ready.entries()) {
          const trackingCode = `DL-${String(seqs[i]!.n).padStart(6, "0")}`;
          const o = await tx.order.create({
            data: {
              trackingCode, merchantId: r.merchantId, barcode: r.barcode, externalRef: r.externalRef, customerName: r.customerName, phone: r.phone,
              phoneAlt: r.phoneAlt, address: r.address, zoneId: r.zoneId, city: r.city, notes: r.notes, codAmount: r.cod, currency: r.currency,
              deliveryFee: r.fee, feeRuleId: r.feeRuleId, feeSource: r.feeSource, source: "IMPORT", importId: imp.id, createdById: actor.id,
            },
            select: { id: true },
          });
          await tx.orderEvent.create({ data: { orderId: o.id, type: "CREATED", dimension: "lifecycle", toState: "REGISTERED", actorId: actor.id, note: `Imported from ${p.fileName.slice(0, 80)}` } });
          await tx.custodyEvent.create({ data: { orderId: o.id, toCustody: "AT_MERCHANT", actorId: actor.id, reason: "Registered — package at merchant" } });
        }
        await audit({ actorId: actor.id, action: "order.import", entityType: "OrderImport", entityId: imp.id, after: { fileName: p.fileName, rows: preview.rows.length, created: ready.length } }, tx);
        return { importId: imp.id, created: ready.length, skipped: preview.rows.length - ready.length, replay: false };
      },
      { timeout: 60_000 },
    );
    return result;
  } catch (e) {
    if (typeof e === "object" && e && "code" in e && e.code === "P2002") {
      const again = await db.orderImport.findUnique({ where: { idempotencyKey: key } });
      if (again) return { importId: again.id, created: again.createdCount, skipped: again.rowCount - again.createdCount, replay: true };
      throw new ImportFileError("Some barcodes were registered while you were importing — preview the file again");
    }
    throw e;
  }
}
