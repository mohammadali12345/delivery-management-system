import "server-only";
import { CUSTODY_FOR_STATUS } from "@/domain/state/order-states";
import { db } from "@/server/db";

/**
 * Integrity of the custody records:
 * - withoutHistory: orders with no custody event at all
 * - historyMismatch: orders whose latest custody event disagrees with orders.custody / holder
 * - statusMismatch: orders whose lifecycle status cannot coexist with their custody
 */
export async function custodyIntegrity() {
  const pairs = Object.entries(CUSTODY_FOR_STATUS).flatMap(([s, cs]) => cs.map((c) => `('${s}','${c}')`)).join(",");
  const [r] = await db.$queryRawUnsafe<{ total: bigint; without: bigint; mismatched: bigint; status_mismatch: bigint }[]>(`
    WITH latest AS (
      SELECT DISTINCT ON ("orderId") "orderId", "toCustody", "toHolderId"
        FROM custody_events ORDER BY "orderId", "createdAt" DESC, "txId" DESC, id DESC
    )
    SELECT count(*) AS total,
           count(*) FILTER (WHERE l."orderId" IS NULL) AS without,
           count(*) FILTER (WHERE l."orderId" IS NOT NULL AND (l."toCustody" <> o.custody OR l."toHolderId" IS DISTINCT FROM o."custodyHolderId")) AS mismatched,
           count(*) FILTER (WHERE (o.status::text, o.custody::text) NOT IN (${pairs})) AS status_mismatch
      FROM orders o LEFT JOIN latest l ON l."orderId" = o.id`);
  const n = (v: bigint | undefined) => Number(v ?? 0);
  const out = { total: n(r?.total), withoutHistory: n(r?.without), historyMismatch: n(r?.mismatched), statusMismatch: n(r?.status_mismatch) };
  return { ...out, ok: out.withoutHistory === 0 && out.historyMismatch === 0 && out.statusMismatch === 0 };
}
