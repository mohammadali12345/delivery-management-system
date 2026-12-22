// Route × role authorization smoke test (development only).
//
//   npm run smoke            (needs the dev server on http://localhost:3000)
//
// For every page/route file it reads the permission the file requires
// (requirePermission("…")), opens a short-lived session for one seed user per
// role, requests the route, and compares what happened with the permission
// matrix: allowed roles must get the page, everyone else must be turned away.
// Any 5xx is a failure. Sessions are deleted at the end. Refuses to run against
// anything but a local database.
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { hasPermission, type Permission } from "../src/domain/permissions";
import type { Role } from "../src/generated/prisma/enums";

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:3000";
const url = process.env.DATABASE_URL ?? "";
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error("smoke-routes only runs against a local database");

const ROLES: Role[] = ["SUPER_ADMIN", "OPS_MANAGER", "DATA_ENTRY", "PICKUP", "WAREHOUSE", "DRIVER", "ACCOUNTANT", "MERCHANT"];

type Route = { path: string; file: string; permission: Permission | null; staffShell: boolean; redirectOnly: boolean };

function discover(): Route[] {
  return (readdirSync("src/app", { recursive: true }) as string[])
    .map((f) => `src/app/${f.replaceAll("\\", "/")}`)
    .filter((f) => f.endsWith("/page.tsx") || f.endsWith("/route.ts"))
    .map((file) => {
      const src = readFileSync(file, "utf8");
      // Pages use requirePermission("…"); route handlers check hasPermission(actor.role, "…").
      const permission = (src.match(/requirePermission\("([^"]+)"\)/)?.[1] ?? src.match(/hasPermission\(actor\.role, "([^"]+)"\)/)?.[1] ?? null) as Permission | null;
      const redirectOnly = !permission && /\bredirect\(/.test(src) && !/requireActor/.test(src);
      const path = file.replace(/^src\/app/, "").replace(/\/\([^)]+\)/g, "").replace(/\/(page\.tsx|route\.ts)$/, "") || "/";
      return { path, file, permission, staffShell: /[\/]\(app(-v2)?\)[\/]/.test(file), redirectOnly };
    })
    // Public pages and pages that only redirect elsewhere have nothing to authorize.
    .filter((r) => !r.redirectOnly && r.path !== "/" && r.path !== "/login" && r.path !== "/unauthorized");
}

const c = new pg.Client({ connectionString: url });
await c.connect();
const one = async (sql: string, params: unknown[] = []) => ((await c.query(sql, params)).rows[0] as { id: string } | undefined)?.id;

// Sample ids for dynamic segments.
const ids: Record<string, string | undefined> = {
  "/dispatch/[id]": await one(`select id from batches where type='DISPATCH' order by "openedAt" desc limit 1`),
  "/dispatch/[id]/manifest": await one(`select id from batches where type='DISPATCH' order by "openedAt" desc limit 1`),
  "/pickup/[id]": await one(`select id from batches where type='PICKUP' order by "openedAt" desc limit 1`),
  "/warehouse/receive/[id]": await one(`select id from batches where type='WAREHOUSE_RECEIPT' order by "openedAt" desc limit 1`),
  "/returns/receive/[id]": await one(`select id from batches where type='RETURN_RECEIPT' order by "openedAt" desc limit 1`),
  "/returns/handover/[id]": await one(`select id from batches where type='MERCHANT_RETURN' order by "openedAt" desc limit 1`),
  "/orders/[id]": await one(`select id from orders order by "createdAt" desc limit 1`),
  "/preview/orders/[id]": await one(`select id from orders order by "createdAt" desc limit 1`),
  // Only open receipts have a preview console; closed ones redirect to the current page by design.
  "/preview/warehouse/receive/[id]": await one(`select id from batches where type='WAREHOUSE_RECEIPT' and status='OPEN' order by "openedAt" desc limit 1`),
  "/orders/[id]/edit": await one(`select id from orders where status='REGISTERED' limit 1`),
  "/merchants/[id]": await one(`select id from merchants limit 1`),
  "/merchants/[id]/edit": await one(`select id from merchants limit 1`),
  "/drivers/[id]": await one(`select id from users where role='DRIVER' limit 1`),
  "/accounting/advances/[id]": await one(`select id from merchant_advances limit 1`).catch(() => undefined),
  "/accounting/settlements/[id]": await one(`select id from driver_settlements limit 1`).catch(() => undefined),
};

// One active seed user per role and a session for each.
const tokens = new Map<Role, string>();
const users = new Map<Role, string>();
for (const role of ROLES) {
  const id = await one(`select id from users where role=$1 and "isActive" and not "mustChangePassword" order by email limit 1`, [role]);
  if (!id) throw new Error(`No active ${role} user — run the seed first`);
  const token = randomBytes(32).toString("base64url");
  await c.query(
    `insert into sessions (id, "tokenHash", "userId", "expiresAt", "userAgent") values ($1,$2,$3, now() + interval '30 minutes', 'smoke-routes')`,
    [`smoke_${randomBytes(8).toString("hex")}`, createHash("sha256").update(token).digest("hex"), id],
  );
  tokens.set(role, token);
  users.set(role, id);
}
// Role-scoped samples: the driver's own order, the merchant's own order.
ids["/driver/orders/[id]"] = await one(`select id from orders where "driverId"=$1 limit 1`, [users.get("DRIVER")]);
ids["/portal/orders/[id]"] = await one(`select o.id from orders o join users u on u."merchantId"=o."merchantId" where u.id=$1 limit 1`, [users.get("MERCHANT")]);

// Preview twins use the same sample records as the screens they preview.
for (const [key, id] of Object.entries({ ...ids })) if (!key.startsWith("/preview")) ids[`/preview${key}`] ??= id;

type Outcome = "page" | "denied" | "not-found" | "error";
async function hit(path: string, role: Role): Promise<{ outcome: Outcome; status: number }> {
  const res = await fetch(BASE + path, { redirect: "manual", headers: { cookie: `dms_session=${tokens.get(role)}` } });
  const body = res.status === 200 ? await res.text() : "";
  if (res.status >= 500) return { outcome: "error", status: res.status };
  if (res.status === 404) return { outcome: "not-found", status: 404 };
  if (res.status >= 300 && res.status < 400) return { outcome: "denied", status: res.status };
  if (res.status >= 400) return { outcome: "denied", status: res.status };
  // Streaming pages redirect in-page (HTTP 200 + redirect marker).
  if (body.includes("__next-page-redirect") || body.includes("NEXT_REDIRECT")) return { outcome: "denied", status: 200 };
  return { outcome: "page", status: 200 };
}

const routes = discover();
// Tab-level checks a page guard alone does not express: merchant money is finance-only.
for (const base of ["/merchants/[id]", "/preview/merchants/[id]"]) {
  routes.push({ path: `${base}?tab=finance`, file: "(tab)", permission: "accounting.view", staffShell: true, redirectOnly: false });
}
const problems: string[] = [];
let checks = 0;
let skipped = 0;
for (const r of routes) {
  let path = r.path;
  if (path.includes("[id]")) {
    const id = ids[r.path] ?? ids[r.path.split("?")[0]!];
    if (!id) { skipped++; continue; }
    path = path.replace("[id]", id);
  }
  if (r.path === "/orders/export") path += `?ids=${ids["/orders/[id]"]}`;
  // The roles are independent of each other, so each page is requested for all of them at once.
  await Promise.all(ROLES.map(async (role) => {
    const expectAllowed = (r.permission === null || hasPermission(role, r.permission)) && !(r.staffShell && (role === "DRIVER" || role === "MERCHANT"));
    const { outcome, status } = await hit(path, role);
    checks++;
    if (outcome === "error") problems.push(`${role.padEnd(11)} ${path} → HTTP ${status}`);
    else if (expectAllowed && outcome !== "page" && outcome !== "not-found") problems.push(`${role.padEnd(11)} ${path} → expected page, got ${outcome} (${status})`);
    else if (!expectAllowed && outcome === "page") problems.push(`${role.padEnd(11)} ${path} → expected denial, got the page`);
  }));
}

await c.query(`delete from sessions where "userAgent" = 'smoke-routes'`);
await c.end();
console.log(`${routes.length} routes (${skipped} skipped: no sample record) × ${ROLES.length} roles = ${checks} checks`);
if (problems.length) {
  console.log(`✖ ${problems.length} mismatch(es):\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("✔ 0 mismatches, no server errors");
