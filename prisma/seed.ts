// DEVELOPMENT SEED — fictional merchants, staff, recipients and phone numbers.
// Repeatable (wipes and rebuilds), deterministic, and guarded against production.
// It posts NO ledger entries: advances, settlements and adjustments are not
// implemented yet, so delivered COD shows as "with driver" and verified orders as
// "eligible" — exactly what the real system would show before Phase 5.
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../src/generated/prisma/client.ts";
import type { BatchType, Custody, OrderStatus, ReturnStage, Role, ScanResult } from "../src/generated/prisma/enums.ts";

// ─── Safety guards ───────────────────────────────────────────────────────────
const url = process.env.DATABASE_URL ?? "";
if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed: NODE_ENV=production");
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error("Refusing to seed: DATABASE_URL is not a local database");
const password = process.env.SEED_DEV_PASSWORD;
if (!password || password.length < 8 || password === "CHANGE_ME") throw new Error("Set SEED_DEV_PASSWORD in .env (run `npm run setup`)");

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

// ─── Deterministic randomness ────────────────────────────────────────────────
let s = 20261028;
const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)]!;
const int = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;
const chance = (p: number) => rand() < p;
const HOUR = 3600_000;

// ─── Reference data (fictional) ──────────────────────────────────────────────
const ZONES = [
  ["Achrafieh", "الأشرفية", "Beirut"], ["Hamra", "الحمرا", "Beirut"], ["Verdun", "فردان", "Beirut"], ["Mar Mikhael", "مار مخايل", "Beirut"],
  ["Badaro", "بدارو", "Beirut"], ["Ras Beirut", "رأس بيروت", "Beirut"], ["Jdeideh", "الجديدة", "Mount Lebanon"], ["Dekwaneh", "الدكوانة", "Mount Lebanon"],
  ["Baabda", "بعبدا", "Mount Lebanon"], ["Hazmieh", "الحازمية", "Mount Lebanon"], ["Aley", "عاليه", "Mount Lebanon"], ["Antelias", "أنطلياس", "Mount Lebanon"],
  ["Dbayeh", "ضبية", "Mount Lebanon"], ["Jounieh", "جونية", "Keserwan-Jbeil"], ["Jbeil", "جبيل", "Keserwan-Jbeil"], ["Batroun", "البترون", "North"],
  ["Tripoli", "طرابلس", "North"], ["Saida", "صيدا", "South"], ["Tyre", "صور", "South"], ["Nabatieh", "النبطية", "Nabatieh"],
  ["Zahle", "زحلة", "Bekaa"], ["Chtaura", "شتورة", "Bekaa"],
] as const;

const MERCHANTS = [
  { code: "CGC", name: "Cedar Glow Cosmetics", contact: "Rasha Fakhoury", zone: "Achrafieh", weight: 5, barcode: "num" },
  { code: "MLF", name: "Maison Layal Fashion", contact: "Layal Nassar", zone: "Mar Mikhael", weight: 4, barcode: "pref" },
  { code: "BTH", name: "Byblos Tech Hub", contact: "Karim Abi Rached", zone: "Jbeil", weight: 3, barcode: "pref" },
  { code: "ZCP", name: "Zaatar & Co. Pantry", contact: "Hiba Mansour", zone: "Hamra", weight: 3, barcode: "num" },
  { code: "NKC", name: "Nour Kids Corner", contact: "Nour Haddad", zone: "Jdeideh", weight: 2, barcode: "pref" },
  { code: "ATS", name: "Atlas Sneakers", contact: "Fadi Karam", zone: "Verdun", weight: 2, barcode: "num" },
  { code: "BBR", name: "Bloom by Rania", contact: "Rania Sleiman", zone: "Badaro", weight: 2, barcode: "pref" },
  { code: "OHL", name: "Olive House Living", contact: "Joseph Matar", zone: "Baabda", weight: 1, barcode: "pref" },
] as const;

const FIRST = ["Maya", "Rami", "Lea", "Charbel", "Yara", "Hadi", "Nadine", "Ali", "Rita", "Omar", "Sara", "Georges", "Dana", "Ziad", "Tala", "Elie", "Hala", "Bilal", "Joelle", "Fouad", "Rim", "Tarek", "Celine", "Samir", "Lynn", "Khaled", "Nancy", "Wael", "Christelle", "Mahmoud", "Perla", "Jad"];
const LAST = ["Khoury", "Haddad", "Saad", "Hajj", "Daher", "Nasr", "Aoun", "Chamoun", "Itani", "Salameh", "Gemayel", "Fares", "Rizk", "Jaber", "Hamdan", "Assaf", "Sfeir", "Moussa", "Zein", "Karam", "Abboud", "Tannous", "Hachem", "Mrad"];
const STREETS = ["Main St.", "Sassine St.", "Bliss St.", "Armenia St.", "Pasteur St.", "Mar Elias St.", "Spears St.", "Abdel Aziz St.", "Gouraud St.", "Monot St.", "Church St.", "Highway service road", "Old Saida Rd.", "Seaside Rd."];
const NOTES = [null, null, null, "Call before arriving", "Fragile — handle with care", "Deliver after 4 PM", "Leave with the concierge", "Customer prefers WhatsApp", null];
const CANCEL_REASONS = ["Customer refused the package", "Customer unreachable after 3 attempts", "Wrong address, customer cancelled", "Merchant requested cancellation", "Customer changed their mind"];
const ATTEMPT_REASONS = ["No answer at the door", "Phone switched off", "Customer asked to come back later"];

const phoneNumber = () => {
  const prefix = pick(["3", "70", "71", "76", "78", "79", "81"]);
  return `+961${prefix}${String(int(0, 999999)).padStart(6, "0")}`;
};

async function main() {
  const nonDemo = await db.order.count({ where: { isDemo: false } }).catch(() => 0);
  if (nonDemo > 0 && !process.argv.includes("--force")) {
    throw new Error(`Refusing to seed: ${nonDemo} non-demo orders exist. Re-run with --force to wipe them.`);
  }

  console.log("• Wiping development data…");
  const tables = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);

  const passwordHash = await hash(password!, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const now = new Date();

  // Zones
  const zones = ZONES.map(([name, nameAr, region], i) => ({ id: randomUUID(), name, nameAr, region, sortOrder: i }));
  await db.zone.createMany({ data: zones });
  const zoneByName = new Map(zones.map((z) => [z.name, z]));

  // Merchants
  const merchants = MERCHANTS.map((m) => ({
    id: randomUUID(),
    code: m.code,
    name: m.name,
    contactName: m.contact,
    phone: phoneNumber(),
    email: `${m.code.toLowerCase()}@merchant.dev.local`,
    address: `${pick(STREETS)}, ${m.zone}`,
    zoneId: zoneByName.get(m.zone)!.id,
    defaultCurrency: "USD" as const,
    notes: "Development data — fictional merchant",
    createdAt: new Date(now.getTime() - 60 * 24 * HOUR),
  }));
  await db.merchant.createMany({ data: merchants });

  // Staff, drivers, merchant users
  type U = { id: string; name: string; email: string; role: Role; merchantId?: string; phone: string };
  const u = (name: string, email: string, role: Role, merchantId?: string): U => ({ id: randomUUID(), name, email, role, merchantId, phone: phoneNumber() });
  const admin = u("Nadine Saliba", "superadmin@dev.local", "SUPER_ADMIN");
  const ops = u("Marc Rahme", "ops@dev.local", "OPS_MANAGER");
  const dataEntry = u("Lara Youssef", "dataentry@dev.local", "DATA_ENTRY");
  const pickups = [u("Hassan Barakat", "pickup1@dev.local", "PICKUP"), u("Tony Azar", "pickup2@dev.local", "PICKUP")];
  const warehouse = u("Ghassan Ibrahim", "warehouse@dev.local", "WAREHOUSE");
  const accountant = u("Mira Kassab", "accountant@dev.local", "ACCOUNTANT");
  const drivers = [
    u("Ahmad Darwish", "driver1@dev.local", "DRIVER"), u("Elie Bou Saab", "driver2@dev.local", "DRIVER"),
    u("Mohammad Kanaan", "driver3@dev.local", "DRIVER"), u("Johnny Maalouf", "driver4@dev.local", "DRIVER"),
    u("Youssef Chehab", "driver5@dev.local", "DRIVER"), u("Rabih Antoun", "driver6@dev.local", "DRIVER"),
  ];
  const merchantUsers = [
    u("Rasha Fakhoury", "merchant.cgc@dev.local", "MERCHANT", merchants[0]!.id),
    u("Layal Nassar", "merchant.mlf@dev.local", "MERCHANT", merchants[1]!.id),
  ];
  const users = [admin, ops, dataEntry, ...pickups, warehouse, accountant, ...drivers, ...merchantUsers];
  await db.user.createMany({ data: users.map((x) => ({ ...x, passwordHash, createdAt: new Date(now.getTime() - 60 * 24 * HOUR) })) });

  const regionDrivers: Record<string, U[]> = {
    Beirut: [drivers[0]!, drivers[1]!],
    "Mount Lebanon": [drivers[2]!, drivers[3]!],
    "Keserwan-Jbeil": [drivers[3]!],
    North: [drivers[4]!],
    South: [drivers[5]!],
    Nabatieh: [drivers[5]!],
    Bekaa: [drivers[4]!],
  };
  await db.driverProfile.createMany({
    data: drivers.map((d, i) => ({ userId: d.id, vehicle: i % 3 === 0 ? "Scooter" : "Motorbike", plateNumber: `M ${int(100000, 999999)}`, homeZoneId: zones[i * 3]!.id })),
  });

  // The only fee rule seeded is the documented default ($5, BUSINESS_RULES §3.1).
  const globalFee = await db.feeRule.create({
    data: { scope: "GLOBAL", currency: "USD", amount: "5.00", effectiveFrom: new Date(now.getTime() - 90 * 24 * HOUR), createdById: admin.id },
  });
  await db.setting.create({
    data: { key: "company", value: { name: "Demo Delivery Co. (dev)", phone: "+961 1 000 000", email: "ops@dev.local", address: "Beirut, Lebanon" }, updatedBy: admin.id },
  });

  // ─── Orders ────────────────────────────────────────────────────────────────
  type Ev = Prisma.OrderEventCreateManyInput;
  const orders: Prisma.OrderCreateManyInput[] = [];
  const events: Ev[] = [];
  const custodyEvents: Prisma.CustodyEventCreateManyInput[] = [];
  const stages: { id: string; merchantId: string; pickupAgentId: string; driverId: string | null; pickedUpAt?: Date; receivedAt?: Date; dispatchedAt?: Date; missing?: boolean; returnedAt?: Date }[] = [];
  const weights = MERCHANTS.flatMap((m, i) => Array(m.weight).fill(i) as number[]);
  const DAYS = 45;
  let missingLeft = 2;
  let staleLeft = 4;

  const drafts: { createdAt: Date; mi: number }[] = [];
  for (let d = DAYS; d >= 0; d--) {
    const day = new Date(now.getTime() - d * 24 * HOUR);
    const dow = day.getUTCDay();
    const n = dow === 0 ? int(3, 6) : dow === 6 ? int(8, 12) : int(12, 22);
    for (let i = 0; i < n; i++) {
      const created = new Date(day);
      created.setUTCHours(int(6, 15), int(0, 59), int(0, 59), 0); // 9:00–18:59 Beirut
      if (created > now) continue;
      drafts.push({ createdAt: created, mi: pick(weights) });
    }
  }
  drafts.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  let seq = 1000;
  for (const { createdAt, mi } of drafts) {
    const m = MERCHANTS[mi]!;
    const merchant = merchants[mi]!;
    const zone = chance(0.55) ? pick(zones.filter((z) => z.region === "Beirut" || z.region === "Mount Lebanon")) : pick(zones);
    const driver = pick(regionDrivers[zone.region]!);
    const pickupAgent = pickups[mi % 2]!;
    const id = randomUUID();
    const tracking = `DL-${String(++seq).padStart(6, "0")}`;
    const lbp = chance(0.05);
    const currency = lbp ? "LBP" : "USD";
    const cod = lbp ? `${int(10, 120) * 50000}.00` : `${(int(8, 180) + pick([0, 0, 0.5, 0.99, 0.25])).toFixed(2)}`;
    const fee = lbp ? "450000.00" : "5.00";

    // Stage timestamps; the order stops at the first stage that lies in the future.
    // Invoices registered after ~15:00 Beirut are collected the next morning.
    let pickedUpAt = new Date(createdAt.getTime() + int(2, 5) * HOUR + int(0, 59) * 60000);
    if (createdAt.getUTCHours() >= 13) {
      pickedUpAt = new Date(createdAt);
      pickedUpAt.setUTCDate(pickedUpAt.getUTCDate() + 1);
      pickedUpAt.setUTCHours(int(7, 9), int(0, 59), 0, 0);
    }
    const receivedAt = new Date(pickedUpAt.getTime() + int(1, 3) * HOUR);
    const dispatchDay = new Date(receivedAt);
    dispatchDay.setUTCDate(dispatchDay.getUTCDate() + 1);
    dispatchDay.setUTCHours(int(6, 8), int(0, 59), 0, 0);
    const dispatchedAt = dispatchDay;
    const outcomeAt = new Date(dispatchedAt.getTime() + int(1, 9) * HOUR + int(0, 59) * 60000);

    const roll = rand();
    const outcome: "DELIVERED" | "CANCELLED" | "ATTEMPTED" | "POSTPONED" = roll < 0.88 ? "DELIVERED" : roll < 0.965 ? "CANCELLED" : roll < 0.985 ? "ATTEMPTED" : "POSTPONED";

    let status: OrderStatus = "REGISTERED";
    let custody: Custody = "AT_MERCHANT";
    let holder: string | null = null;
    let returnStage: ReturnStage = "NONE";
    let fin: "NOT_ELIGIBLE" | "ELIGIBLE" = "NOT_ELIGIBLE";
    let codStatus: "NOT_COLLECTED" | "HELD_BY_DRIVER" | "NOT_APPLICABLE" = "NOT_COLLECTED";
    let cancelReason: string | null = null;
    const t: { pickedUpAt?: Date; receivedAt?: Date; dispatchedAt?: Date; deliveredAt?: Date; cancelledAt?: Date } = {};
    const ev = (type: string, dimension: string, from: string | null, to: string, at: Date, actorId: string, note: string) =>
      events.push({ id: randomUUID(), orderId: id, type, dimension, fromState: from, toState: to, createdAt: at, actorId, note });

    // Custody history mirrors what the scan engine records (latest row = current custody).
    let curC: Custody | null = null;
    let curH: string | null = null;
    const cmove = (to: Custody, holderId: string | null, at: Date, actorId: string, reason: string) => {
      custodyEvents.push({ id: randomUUID(), orderId: id, fromCustody: curC, toCustody: to, fromHolderId: curH, toHolderId: holderId, actorId, reason, createdAt: at });
      curC = to;
      curH = holderId;
    };

    ev("CREATED", "lifecycle", null, "REGISTERED", createdAt, dataEntry.id, "Registered from merchant invoice");
    cmove("AT_MERCHANT", null, createdAt, dataEntry.id, "Registered — package at merchant");
    const stage: (typeof stages)[number] = { id, merchantId: merchant.id, pickupAgentId: pickupAgent.id, driverId: null };

    if (pickedUpAt <= now) {
      status = "PICKED_UP"; custody = "WITH_PICKUP_AGENT"; holder = pickupAgent.id; t.pickedUpAt = pickedUpAt; stage.pickedUpAt = pickedUpAt;
      ev("PICKED_UP", "custody", "AT_MERCHANT", "WITH_PICKUP_AGENT", pickedUpAt, pickupAgent.id, "Collected from merchant");
      cmove("WITH_PICKUP_AGENT", holder, pickedUpAt, pickupAgent.id, "Collected from merchant");
      const ageDays = (now.getTime() - createdAt.getTime()) / (24 * HOUR);
      if (missingLeft > 0 && ageDays > 1.5 && ageDays < 4 && chance(0.05)) {
        missingLeft--;
        custody = "MISSING"; holder = pickupAgent.id; stage.missing = true;
        ev("MISSING", "custody", "WITH_PICKUP_AGENT", "MISSING", receivedAt, warehouse.id, "Not received at warehouse — flagged missing");
        cmove("MISSING", holder, receivedAt, warehouse.id, "Not received at warehouse — flagged missing");
      } else if (receivedAt <= now) {
        status = "IN_WAREHOUSE"; custody = "AT_WAREHOUSE"; holder = null; fin = "ELIGIBLE"; t.receivedAt = receivedAt; stage.receivedAt = receivedAt;
        ev("RECEIVED", "custody", "WITH_PICKUP_AGENT", "AT_WAREHOUSE", receivedAt, warehouse.id, "Received and verified at warehouse");
        cmove("AT_WAREHOUSE", holder, receivedAt, warehouse.id, "Received and verified at warehouse");
        const stale = staleLeft > 0 && ageDays > 3.5 && ageDays < 6 && chance(0.06);
        if (stale) staleLeft--;
        if (!stale && dispatchedAt <= now) {
          status = "OUT_FOR_DELIVERY"; custody = "WITH_DRIVER"; holder = driver.id; t.dispatchedAt = dispatchedAt; stage.dispatchedAt = dispatchedAt; stage.driverId = driver.id;
          ev("DISPATCHED", "custody", "AT_WAREHOUSE", "WITH_DRIVER", dispatchedAt, warehouse.id, `Loaded for delivery — ${driver.name}`);
          cmove("WITH_DRIVER", holder, dispatchedAt, warehouse.id, `Loaded for delivery — ${driver.name}`);
          if (outcomeAt <= now) {
            if (outcome === "DELIVERED") {
              status = "DELIVERED"; custody = "DELIVERED_TO_RECIPIENT"; holder = null; codStatus = "HELD_BY_DRIVER"; t.deliveredAt = outcomeAt;
              ev("DELIVERED", "lifecycle", "OUT_FOR_DELIVERY", "DELIVERED", outcomeAt, driver.id, "Delivered to recipient");
              cmove("DELIVERED_TO_RECIPIENT", null, outcomeAt, driver.id, "Delivered to recipient");
            } else if (outcome === "CANCELLED") {
              status = "CANCELLED"; codStatus = "NOT_APPLICABLE"; fin = "NOT_ELIGIBLE"; cancelReason = pick(CANCEL_REASONS); t.cancelledAt = outcomeAt; returnStage = "RETURN_PENDING";
              ev("CANCELLED", "lifecycle", "OUT_FOR_DELIVERY", "CANCELLED", outcomeAt, ops.id, cancelReason);
              const backAt = new Date(outcomeAt.getTime() + (ageDays > 3 ? int(5, 20) : int(30, 40)) * HOUR);
              if (backAt <= now) {
                custody = "AT_WAREHOUSE"; holder = null; returnStage = "RECEIVED_AT_WAREHOUSE";
                ev("RETURN_RECEIVED", "custody", "WITH_DRIVER", "AT_WAREHOUSE", backAt, warehouse.id, "Return scanned back at warehouse");
                cmove("AT_WAREHOUSE", holder, backAt, warehouse.id, "Return scanned back at warehouse");
                const toMerchant = new Date(backAt.getTime() + int(48, 120) * HOUR);
                if (toMerchant <= now) {
                  custody = "RETURNED_TO_MERCHANT"; returnStage = "RETURNED_TO_MERCHANT"; stage.returnedAt = toMerchant;
                  ev("RETURNED_TO_MERCHANT", "custody", "AT_WAREHOUSE", "RETURNED_TO_MERCHANT", toMerchant, pickupAgent.id, "Handed back to merchant");
                  cmove("RETURNED_TO_MERCHANT", holder, toMerchant, pickupAgent.id, "Handed back to merchant");
                } else if (chance(0.5)) {
                  returnStage = "READY_FOR_MERCHANT";
                }
              }
            } else if (now.getTime() - outcomeAt.getTime() < 20 * HOUR) {
              status = outcome;
              ev(outcome, "lifecycle", "OUT_FOR_DELIVERY", outcome, outcomeAt, driver.id, outcome === "ATTEMPTED" ? pick(ATTEMPT_REASONS) : "Customer asked for another day");
            } else {
              // Old failed attempt that was later delivered on retry.
              const retry = new Date(outcomeAt.getTime() + 24 * HOUR);
              ev("ATTEMPTED", "lifecycle", "OUT_FOR_DELIVERY", "ATTEMPTED", outcomeAt, driver.id, pick(ATTEMPT_REASONS));
              if (retry <= now) {
                status = "DELIVERED"; custody = "DELIVERED_TO_RECIPIENT"; holder = null; codStatus = "HELD_BY_DRIVER"; t.deliveredAt = retry;
                ev("DELIVERED", "lifecycle", "OUT_FOR_DELIVERY", "DELIVERED", retry, driver.id, "Delivered on second attempt");
                cmove("DELIVERED_TO_RECIPIENT", null, retry, driver.id, "Delivered on second attempt");
              } else status = "ATTEMPTED";
            }
          }
        }
      }
    }

    stages.push(stage);
    orders.push({
      id,
      trackingCode: tracking,
      merchantId: merchant.id,
      barcode: m.barcode === "num" ? `${String(int(100000000, 999999999))}${int(100, 999)}` : `${m.code}-${String(seq * 7 + int(0, 6)).padStart(6, "0")}`,
      externalRef: chance(0.4) ? `#${int(1000, 9999)}` : null,
      customerName: `${pick(FIRST)} ${pick(LAST)}`,
      phone: phoneNumber(),
      phoneAlt: chance(0.15) ? phoneNumber() : null,
      address: `Bldg ${int(1, 90)}, ${pick(STREETS)}, floor ${int(0, 9)}`,
      zoneId: zone.id,
      city: zone.name,
      notes: pick(NOTES),
      codAmount: cod,
      currency,
      deliveryFee: fee,
      feeRuleId: lbp ? null : globalFee.id,
      feeSource: lbp ? "OVERRIDE" : "GLOBAL",
      status,
      returnStage,
      custody,
      custodyHolderId: holder,
      merchantFinStatus: fin,
      codStatus,
      // Demo deliveries collected exactly the expected COD.
      codCollected: status === "DELIVERED" ? cod : null,
      pickupAgentId: t.pickedUpAt ? pickupAgent.id : null,
      driverId: t.dispatchedAt ? driver.id : null,
      cancelReason,
      ...t,
      isDemo: true,
      createdById: dataEntry.id,
      createdAt,
      updatedAt: createdAt,
    });
  }

  // Pending-validation orders from the merchant portal (preview of Phase 6 flow).
  for (let i = 0; i < 3; i++) {
    const id = randomUUID();
    const createdAt = new Date(now.getTime() - int(1, 8) * HOUR);
    orders.push({
      id, trackingCode: `DL-${String(++seq).padStart(6, "0")}`, merchantId: merchants[0]!.id, barcode: `${String(int(100000000, 999999999))}${int(100, 999)}`,
      customerName: `${pick(FIRST)} ${pick(LAST)}`, phone: phoneNumber(), address: `Bldg ${int(1, 90)}, ${pick(STREETS)}`, zoneId: pick(zones).id,
      codAmount: `${int(15, 90)}.00`, currency: "USD", deliveryFee: "5.00", feeRuleId: globalFee.id, feeSource: "GLOBAL", status: "PENDING_VALIDATION",
      source: "MERCHANT_PORTAL", isDemo: true, createdById: merchantUsers[0]!.id, createdAt, updatedAt: createdAt,
    });
    events.push({ id: randomUUID(), orderId: id, type: "CREATED", dimension: "lifecycle", toState: "PENDING_VALIDATION", createdAt, actorId: merchantUsers[0]!.id, note: "Submitted from merchant portal" });
    custodyEvents.push({ id: randomUUID(), orderId: id, toCustody: "AT_MERCHANT", actorId: merchantUsers[0]!.id, reason: "Registered — package at merchant", createdAt });
  }

  console.log(`• Inserting ${orders.length} orders and ${events.length} events…`);
  for (let i = 0; i < orders.length; i += 500) await db.order.createMany({ data: orders.slice(i, i + 500) });
  for (let i = 0; i < events.length; i += 1000) await db.orderEvent.createMany({ data: events.slice(i, i + 1000) });
  for (let i = 0; i < custodyEvents.length; i += 1000) await db.custodyEvent.createMany({ data: custodyEvents.slice(i, i + 1000) });
  await db.$executeRawUnsafe(`SELECT setval('order_tracking_seq', ${seq})`);

  // ─── Batches, items & scan events ──────────────────────────────────────────
  const batches: Prisma.BatchCreateManyInput[] = [];
  const items: Prisma.BatchItemCreateManyInput[] = [];
  const scans: Prisma.ScanEventCreateManyInput[] = [];
  const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Beirut" }).format(d).replaceAll("-", "");
  const counters = new Map<string, number>();
  const code = (prefix: string, d: Date) => {
    const k = `${prefix}-${dayKey(d)}`;
    const n = (counters.get(k) ?? 0) + 1;
    counters.set(k, n);
    return `${k}-${String(n).padStart(3, "0")}`;
  };
  const scan = (batchId: string, orderId: string | null, raw: string, result: ScanResult, userId: string, at: Date) =>
    scans.push({ id: randomUUID(), clientScanId: randomUUID(), batchId, orderId, rawCode: raw, result, userId, createdAt: at, device: "seed" });
  const barcodeOf = new Map(orders.map((o) => [o.id!, o.barcode]));

  const group = <T,>(arr: T[], key: (x: T) => string) => arr.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map<string, T[]>());
  const addBatch = (type: BatchType, list: typeof stages, at: (s: (typeof stages)[number]) => Date, assigneeId: string, openedById: string, merchantId: string | null, opts: { missing?: (s: (typeof stages)[number]) => boolean } = {}) => {
    const first = at(list[0]!);
    const id = randomUUID();
    const last = list.reduce((mx, x) => (at(x) > mx ? at(x) : mx), first);
    batches.push({ id, code: code({ PICKUP: "PK", WAREHOUSE_RECEIPT: "WR", DISPATCH: "DS", RETURN_RECEIPT: "RR", MERCHANT_RETURN: "MR" }[type], first), type, status: "CLOSED", merchantId, assigneeId, openedById, openedAt: new Date(first.getTime() - 20 * 60000), closedAt: new Date(last.getTime() + 10 * 60000) });
    for (const st of list) {
      const missing = opts.missing?.(st) ?? false;
      items.push({ id: randomUUID(), batchId: id, orderId: st.id, expected: true, result: missing ? "MISSING" : "SCANNED", scannedAt: missing ? null : at(st), scannedById: missing ? null : assigneeId });
      if (!missing) scan(id, st.id, barcodeOf.get(st.id)!, "OK", assigneeId, at(st));
    }
    return id;
  };

  const pickupBatches: { id: string; list: typeof stages }[] = [];
  for (const list of group(stages.filter((x) => x.pickedUpAt), (x) => `${x.merchantId}|${x.pickupAgentId}|${dayKey(x.pickedUpAt!)}`).values()) {
    const bid = addBatch("PICKUP", list, (x) => x.pickedUpAt!, list[0]!.pickupAgentId, ops.id, list[0]!.merchantId);
    pickupBatches.push({ id: bid, list });
    if (chance(0.12)) scan(bid, list[0]!.id, barcodeOf.get(list[0]!.id)!, "DUPLICATE", list[0]!.pickupAgentId, new Date(list[0]!.pickedUpAt!.getTime() + 15000));
    if (chance(0.06)) scan(bid, null, `UNREG-${int(10000, 99999)}`, "UNKNOWN", list[0]!.pickupAgentId, list[0]!.pickedUpAt!);
  }
  const receiptOf = new Map<string, string>();
  for (const list of group(stages.filter((x) => x.receivedAt || x.missing), (x) => dayKey(x.receivedAt ?? new Date(x.pickedUpAt!.getTime() + 2 * HOUR))).values()) {
    const rid = addBatch("WAREHOUSE_RECEIPT", list, (x) => x.receivedAt ?? new Date(x.pickedUpAt!.getTime() + 2 * HOUR), warehouse.id, warehouse.id, null, { missing: (x) => !!x.missing });
    for (const x of list) receiptOf.set(x.id, rid);
  }
  // A pickup batch counts as received once every package it collected went through a receipt;
  // the rest stay "incoming" on the warehouse receiving screen.
  for (const pb of pickupBatches) {
    const rid = receiptOf.get(pb.list[0]!.id);
    if (rid && pb.list.every((x) => receiptOf.has(x.id))) batches.find((b) => b.id === pb.id)!.receivedInId = rid;
  }
  for (const list of group(stages.filter((x) => x.dispatchedAt), (x) => `${x.driverId}|${dayKey(x.dispatchedAt!)}`).values()) {
    addBatch("DISPATCH", list, (x) => x.dispatchedAt!, list[0]!.driverId!, warehouse.id, null);
  }

  // Open pickup batches for today's registered orders (expected, not yet scanned).
  const pendingByMerchant = group(orders.filter((o) => o.status === "REGISTERED"), (o) => o.merchantId);
  for (const [merchantId, list] of pendingByMerchant) {
    const id = randomUUID();
    const mi = merchants.findIndex((m) => m.id === merchantId);
    batches.push({ id, code: code("PK", now), type: "PICKUP", status: "OPEN", merchantId, assigneeId: (mi % 2 === 0 ? pickups[0] : pickups[1])!.id, openedById: ops.id, openedAt: now, notes: "Scheduled pickup" });
    for (const o of list) items.push({ id: randomUUID(), batchId: id, orderId: o.id!, expected: true, result: "PENDING" });
  }

  await db.batch.createMany({ data: batches.map((b) => ({ ...b, receivedInId: null })) });
  for (const b of batches.filter((x) => x.receivedInId)) await db.batch.update({ where: { id: b.id }, data: { receivedInId: b.receivedInId } });
  for (let i = 0; i < items.length; i += 1000) await db.batchItem.createMany({ data: items.slice(i, i + 1000) });
  for (let i = 0; i < scans.length; i += 1000) await db.scanEvent.createMany({ data: scans.slice(i, i + 1000) });

  await db.auditLog.create({ data: { actorId: admin.id, action: "seed.development", entityType: "System", after: { orders: orders.length, at: now.toISOString() } } });

  const by = orders.reduce<Record<string, number>>((a, o) => ((a[o.status as string] = (a[o.status as string] ?? 0) + 1), a), {});
  console.log("✔ Seeded development data:", { users: users.length, merchants: merchants.length, zones: zones.length, orders: orders.length, batches: batches.length, scans: scans.length, ...by });
  console.log("  Sign in with any *@dev.local account; the password is SEED_DEV_PASSWORD in .env");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
