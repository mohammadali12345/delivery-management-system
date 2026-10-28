import { hasPermission } from "@/domain/permissions";
import { getActor } from "@/server/auth/guard";
import { toCsv } from "@/lib/csv";

/** A ready-to-fill CSV with the recognised column headers and one example row. */
export async function GET() {
  const actor = await getActor();
  if (!actor || !hasPermission(actor.role, "orders.create")) return new Response("Forbidden", { status: 403 });
  const csv = toCsv([
    ["Merchant", "Barcode", "Reference", "Recipient", "Phone", "Phone2", "Address", "Area", "City", "COD", "Currency", "Notes"],
    ["CGC", "CGC-100001", "#4521", "Rana Haddad", "03 123 456", "", "Bldg 12, Hamra St., 3rd floor", "Hamra", "Beirut", "45.00", "USD", "Call before arriving"],
  ]);
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="orders-import-template.csv"' },
  });
}
