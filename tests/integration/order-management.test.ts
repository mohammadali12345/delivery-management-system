// Order edit rules, void, validation and CSV import against real PostgreSQL.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { db } from "@/server/db";
import { ForbiddenError, type Actor } from "@/server/auth/guard";
import { createOrder } from "@/server/modules/orders/service";
import { editOrder, validateOrder, voidOrders } from "@/server/modules/orders/edit";
import { commitImport, previewImport } from "@/server/modules/orders/import";
import { closePickupBatch, createPickupBatch } from "@/server/modules/batches/service";
import { recordScan } from "@/server/modules/scanning/engine";
import { makeMerchant, makeUser, makeZone, resetDb } from "../helpers";

const actor = (u: { id: string; name: string; email: string; role: Actor["role"]; merchantId: string | null }): Actor => ({
  id: u.id, name: u.name, email: u.email, role: u.role, merchantId: u.merchantId, merchantName: null,
});

let ops: Actor, dataEntry: Actor, pickup: Actor, merchant: { id: string }, other: { id: string }, zone: { id: string };

beforeEach(async () => {
  await resetDb();
  await db.$executeRawUnsafe(`SELECT setval('order_tracking_seq', 1000, false)`);
  ops = actor(await makeUser("OPS_MANAGER"));
  dataEntry = actor(await makeUser("DATA_ENTRY"));
  pickup = actor(await makeUser("PICKUP"));
  merchant = await makeMerchant("AAA");
  other = await makeMerchant("BBB");
  zone = await makeZone("Hamra");
  await db.feeRule.create({ data: { scope: "GLOBAL", currency: "USD", amount: "5.00", effectiveFrom: new Date(Date.now() - 86400000), createdById: ops.id } });
});

async function newOrder(barcode = `AAA-${randomUUID().slice(0, 6)}`) {
  const r = await createOrder(dataEntry, { merchantId: merchant.id, barcode, customerName: "Rana Haddad", phone: "03 123 456", address: "Bldg 1, Main St.", zoneId: zone.id, codAmount: "70", currency: "USD" });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return db.order.findUniqueOrThrow({ where: { id: r.data.id } });
}
type O = Awaited<ReturnType<typeof newOrder>>;
const formOf = (o: O) => ({
  version: String(o.version), merchantId: o.merchantId, barcode: o.barcode, customerName: o.customerName, phone: o.phone, address: o.address,
  zoneId: o.zoneId, codAmount: o.codAmount.toFixed(2), currency: o.currency,
});

describe("order editing", () => {
  it("edits freely before pickup, with optimistic locking, audit and timeline", async () => {
    const o = await newOrder();
    const r = await editOrder(dataEntry, o.id, { ...formOf(o), codAmount: "80", barcode: "AAA-NEW-1", address: "Bldg 9, Bliss St." });
    expect(r).toEqual({ ok: true, changed: expect.arrayContaining(["codAmount", "barcode", "address"]) });
    const after = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.codAmount.toFixed(2)).toBe("80.00");
    expect(after.version).toBe(o.version + 1);
    // A second edit based on the old version is refused.
    expect((await editOrder(dataEntry, o.id, { ...formOf(o), address: "Somewhere else" })).ok).toBe(false);
    expect(await db.auditLog.count({ where: { entityId: o.id, action: { startsWith: "order.edit" } } })).toBe(1);
    expect(await db.orderEvent.count({ where: { orderId: o.id, type: "AMOUNTS_EDITED" } })).toBe(1);
  });

  it("after pickup locks identity fields and requires ops + reason for amounts", async () => {
    const o = await newOrder();
    const batch = await createPickupBatch(ops, { merchantId: merchant.id, assigneeId: pickup.id });
    await recordScan(pickup, { batchId: batch.id, code: o.barcode, clientScanId: randomUUID() });
    await closePickupBatch(pickup, batch.id, {});
    const picked = await db.order.findUniqueOrThrow({ where: { id: o.id } });

    expect((await editOrder(dataEntry, o.id, { ...formOf(picked), barcode: "AAA-CHANGED" })).ok).toBe(false);
    expect((await editOrder(dataEntry, o.id, { ...formOf(picked), codAmount: "90" })).ok).toBe(false);
    expect((await editOrder(ops, o.id, { ...formOf(picked), codAmount: "90" })).ok).toBe(false); // no reason
    expect(await editOrder(ops, o.id, { ...formOf(picked), codAmount: "90", reason: "Merchant corrected the invoice" })).toMatchObject({ ok: true });
    // Contact details remain editable by data entry.
    const now = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(await editOrder(dataEntry, o.id, { ...formOf(now), phone: "70 123 456" })).toMatchObject({ ok: true, changed: ["phone"] });
  });

  it("voids only never-collected orders and removes them from open pickup lists", async () => {
    const a = await newOrder();
    const b = await newOrder();
    const batch = await createPickupBatch(ops, { merchantId: merchant.id, assigneeId: pickup.id });
    await recordScan(pickup, { batchId: batch.id, code: b.barcode, clientScanId: randomUUID() });
    const r = await voidOrders(dataEntry, [a.id, b.id], "Merchant cancelled before pickup");
    expect(r).toMatchObject({ ok: true, voided: 1, skipped: 1 });
    expect((await db.order.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("VOIDED");
    expect(await db.batchItem.count({ where: { batchId: batch.id, orderId: a.id } })).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("PICKED_UP");
    await expect(voidOrders(pickup, [a.id], "Not allowed")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("validates or rejects orders awaiting validation", async () => {
    const o = await newOrder();
    await db.order.update({ where: { id: o.id }, data: { status: "PENDING_VALIDATION" } });
    expect((await validateOrder(dataEntry, o.id, false)).ok).toBe(false);
    expect((await validateOrder(dataEntry, o.id, true)).ok).toBe(true);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("REGISTERED");
    expect((await validateOrder(dataEntry, o.id, true)).ok).toBe(false);
  });
});

describe("CSV import", () => {
  const csv = (rows: string[]) => Buffer.from(["Barcode,Name,Phone,Address,Area,COD,Currency", ...rows].join("\n"));

  it("previews row-level errors and imports only valid rows, once", async () => {
    await newOrder("AAA-EXISTS");
    const bytes = csv([
      "AAA-1,Rana Haddad,03 123 456,Bldg 1 Hamra,Hamra,45,USD",
      "AAA-2,Ali Saad,not-a-phone,Bldg 2 Hamra,Hamra,30,USD",
      "AAA-1,Dup Row,03 123 457,Bldg 3 Hamra,Hamra,10,USD",
      "AAA-EXISTS,Old,03 123 458,Bldg 4 Hamra,Hamra,10,USD",
      "AAA-5,Maya Khoury,71 234 567,Bldg 5 Hamra,Nowhere,10,USD",
      "AAA-6,Omar Aoun,76 345 678,Bldg 6 Hamra,hamra,25.5,",
    ]);
    const p = await previewImport(dataEntry, { fileName: "orders.csv", bytes, merchantId: merchant.id });
    expect(p.valid).toBe(2);
    expect(p.rows.map((r) => r.errors.length > 0)).toEqual([false, true, true, true, true, false]);
    expect(p.rows[2]!.errors[0]).toMatch(/Duplicate of line 2/);
    expect(p.rows[3]!.errors[0]).toMatch(/Already registered/);

    const key = randomUUID().replaceAll("-", "");
    const first = await commitImport(dataEntry, { fileName: "orders.csv", bytes, merchantId: merchant.id, idempotencyKey: key });
    const again = await commitImport(dataEntry, { fileName: "orders.csv", bytes, merchantId: merchant.id, idempotencyKey: key });
    expect(first).toMatchObject({ created: 2, skipped: 4, replay: false });
    expect(again).toMatchObject({ importId: first.importId, replay: true });
    const imported = await db.order.findMany({ where: { source: "IMPORT" }, include: { custodyEvents: true } });
    expect(imported).toHaveLength(2);
    expect(imported.every((o) => o.custodyEvents.length === 1 && o.deliveryFee.toFixed(2) === "5.00" && o.importId === first.importId)).toBe(true);
  });

  it("resolves merchants from a column and never mixes them up", async () => {
    const bytes = Buffer.from("Merchant,Barcode,Name,Phone,Address,Area,COD\nAAA,SAME-1,A Person,03123456,Bldg 1 x,Hamra,10\nBBB,SAME-1,B Person,03123457,Bldg 2 x,Hamra,20\nZZZ,SAME-2,C Person,03123458,Bldg 3 x,Hamra,30");
    const p = await previewImport(dataEntry, { fileName: "m.csv", bytes });
    expect(p.rows.map((r) => r.ready?.merchantId ?? null)).toEqual([merchant.id, other.id, null]);
    expect(p.rows[2]!.errors[0]).toMatch(/Unknown merchant/);
  });

  it("reads Excel (.xlsx) files", async () => {
    const bytes = xlsx([
      ["Barcode", "Recipient", "Mobile", "Address", "Area", "Amount"],
      ["XL-1", "Rana Haddad", "03123456", "Bldg 1 Hamra", "Hamra", 45.5],
      ["XL-2", "Ali Saad", "70123456", "Bldg 2 Hamra", "Hamra", 12],
    ]);
    const p = await previewImport(dataEntry, { fileName: "orders.xlsx", bytes, merchantId: merchant.id });
    expect(p.missingRequired).toEqual([]);
    expect(p.rows.map((r) => r.ready?.cod)).toEqual(["45.50", "12.00"]);
  });

  it("is refused for roles without orders.create", async () => {
    await expect(previewImport(pickup, { fileName: "x.csv", bytes: csv(["A-1,Some One,03123456,addr x,Hamra,1,USD"]) })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

/** Builds a minimal one-sheet .xlsx (inline strings + numbers). */
function xlsx(rows: (string | number)[][]) {
  const col = (i: number) => String.fromCharCode(65 + i);
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const sheetRows = rows
    .map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => (typeof v === "number" ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`)).join("")}</row>`)
    .join("");
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Orders" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
}
