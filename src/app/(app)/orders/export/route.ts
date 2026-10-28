import type { NextRequest } from "next/server";
import { hasPermission } from "@/domain/permissions";
import { getActor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { orderScope } from "@/server/modules/orders/scope";
import { toCsv } from "@/lib/csv";
import { formatDateTime } from "@/lib/utils";

/** CSV export of selected orders (?ids=a,b,c — at most 500), respecting row-level scope. */
export async function GET(req: NextRequest) {
  const actor = await getActor();
  if (!actor || !hasPermission(actor.role, "orders.view.all")) return new Response("Forbidden", { status: 403 });
  const ids = (req.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 500);
  const orders = await db.order.findMany({
    where: { AND: [orderScope(actor), { id: { in: ids } }] },
    orderBy: { trackingCode: "asc" },
    include: { merchant: { select: { name: true, code: true } }, zone: { select: { name: true } } },
  });
  await audit({ actorId: actor.id, action: "order.export", entityType: "Order", after: { count: orders.length } });
  const csv = toCsv([
    ["Tracking", "Barcode", "Merchant", "Recipient", "Phone", "Address", "Area", "COD", "Currency", "Fee", "Status", "Custody", "Created"],
    ...orders.map((o) => [o.trackingCode, o.barcode, o.merchant.code, o.customerName, o.phone, o.address, o.zone.name, o.codAmount.toFixed(2), o.currency, o.deliveryFee.toFixed(2), o.status, o.custody, formatDateTime(o.createdAt)]),
  ]);
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="orders-${Date.now()}.csv"` } });
}
