// Printable delivery manifest for a dispatch run (print or "Save as PDF" from the
// browser). Lives outside the staff shell so the printout is just the document.
import { notFound } from "next/navigation";
import { formatMoney, sumByCurrency } from "@/domain/money";
import { tryNormalizePhone } from "@/domain/phone";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { getCompany } from "@/server/modules/settings/service";
import { formatDateTime } from "@/lib/utils";
import { PrintButton } from "./print-button";

export const metadata = { title: "Manifest" };

export default async function ManifestPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("dispatch.view");
  const { id } = await params;
  const [batch, company] = await Promise.all([
    db.batch.findUnique({
      where: { id },
      include: {
        assignee: { select: { name: true, phone: true, driverProfile: { select: { vehicle: true, plateNumber: true } } } },
        openedBy: { select: { name: true } },
        items: {
          where: { result: { in: ["PENDING", "SCANNED"] } },
          orderBy: [{ order: { zone: { sortOrder: "asc" } } }, { order: { trackingCode: "asc" } }],
          include: { order: { select: { trackingCode: true, barcode: true, customerName: true, phone: true, address: true, codAmount: true, currency: true, notes: true, zone: { select: { name: true } }, merchant: { select: { name: true } } } } },
        },
      },
    }),
    getCompany(),
  ]);
  if (!batch || batch.type !== "DISPATCH") notFound();
  const loaded = batch.items.filter((i) => i.result === "SCANNED");
  const rows = batch.status === "OPEN" ? batch.items : loaded;
  const totals = [...sumByCurrency(loaded, (i) => ({ amount: i.order.codAmount.toString(), currency: i.order.currency })).values()];

  return (
    <div className="mx-auto max-w-[1100px] bg-white p-6 text-[12px] text-black print:p-0">
      <style>{`@page { size: A4 landscape; margin: 12mm } @media print { body { background: white } }`}</style>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <div className="text-[18px] font-semibold">{company.name} — Delivery manifest</div>
          <div className="mt-1 font-mono text-[13px]">{batch.code}</div>
          <div className="mt-1">
            Driver: <b>{batch.assignee?.name}</b>
            {batch.assignee?.phone ? ` · ${batch.assignee.phone}` : ""}
            {batch.assignee?.driverProfile?.vehicle ? ` · ${batch.assignee.driverProfile.vehicle}` : ""}
            {batch.assignee?.driverProfile?.plateNumber ? ` (${batch.assignee.driverProfile.plateNumber})` : ""}
          </div>
          <div>Opened {formatDateTime(batch.openedAt)} by {batch.openedBy.name}{batch.closedAt ? ` · loading closed ${formatDateTime(batch.closedAt)}` : " · loading in progress"}</div>
        </div>
        <PrintButton />
      </div>
      {batch.status === "OPEN" && (
        <p className="mb-3 border border-black/40 px-3 py-2">Loading is still open: rows marked &ldquo;not loaded&rdquo; are assigned but have not been scanned onto the vehicle.</p>
      )}
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black text-start">
            {["#", "Order", "Recipient", "Phone", "Address", "Area", "Merchant", "COD", "Status", "Signature"].map((h) => (
              <th key={h} className="px-1.5 py-1 text-start font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((i, n) => (
            <tr key={i.id} className="break-inside-avoid border-b border-black/25 align-top">
              <td className="px-1.5 py-1.5 tabular-nums">{n + 1}</td>
              <td className="px-1.5 py-1.5 font-mono">{i.order.trackingCode}<div className="text-[10.5px] text-black/60">{i.order.barcode}</div></td>
              <td className="px-1.5 py-1.5">{i.order.customerName}</td>
              <td className="whitespace-nowrap px-1.5 py-1.5">{tryNormalizePhone(i.order.phone)?.display ?? i.order.phone}</td>
              <td className="px-1.5 py-1.5">{i.order.address}{i.order.notes ? <div className="text-[10.5px] italic">{i.order.notes}</div> : null}</td>
              <td className="px-1.5 py-1.5">{i.order.zone.name}</td>
              <td className="px-1.5 py-1.5">{i.order.merchant.name}</td>
              <td className="whitespace-nowrap px-1.5 py-1.5 text-end tabular-nums">{formatMoney(i.order.codAmount.toString(), i.order.currency)}</td>
              <td className="px-1.5 py-1.5">{i.result === "SCANNED" ? "loaded" : "not loaded"}</td>
              <td className="w-28 px-1.5 py-1.5" />
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 flex flex-wrap justify-between gap-6">
        <div>
          <div><b>{loaded.length}</b> package(s) loaded{batch.status === "OPEN" ? ` of ${batch.items.length} assigned` : ""}</div>
          <div>COD to collect (loaded packages): {totals.length ? totals.map((t) => t.format()).join(" + ") : "—"}</div>
        </div>
        <div className="grid grid-cols-2 gap-10 pt-6">
          <div className="w-56 border-t border-black pt-1">Warehouse (name & signature)</div>
          <div className="w-56 border-t border-black pt-1">Driver (name & signature)</div>
        </div>
      </div>
    </div>
  );
}
