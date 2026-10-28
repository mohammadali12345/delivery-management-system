import { notFound } from "next/navigation";
import { formatMoney, toDecimal } from "@/domain/money";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { editPolicy } from "@/server/modules/orders/edit";
import { getOrder } from "@/server/modules/orders/queries";
import { PageBody, PageHeader } from "@/components/app/page";
import { OrderStatusBadge } from "@/components/app/status";
import { EditOrderForm } from "./edit-form";

export const metadata = { title: "Edit order" };

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("orders.edit");
  const { id } = await params;
  const order = await getOrder(actor, id);
  if (!order) notFound();
  const policy = editPolicy(actor, order);
  const [merchants, zones] = await Promise.all([
    db.merchant.findMany({ where: { OR: [{ status: "ACTIVE" }, { id: order.merchantId }] }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    db.zone.findMany({ where: { OR: [{ isActive: true }, { id: order.zoneId }] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, region: true } }),
  ]);
  const str = (v: string | null) => v ?? "";
  return (
    <PageBody className="max-w-[960px]">
      <PageHeader title={<>Edit <span className="font-mono">{order.trackingCode}</span></>} meta={<OrderStatusBadge status={order.status} />} description="Changes are audited and shown on the order timeline." />
      {!policy.canEdit ? (
        <p className="rounded-md border border-border bg-surface px-4 py-6 text-center text-[13px] text-muted">{policy.lockedReason ?? "You cannot edit this order."}</p>
      ) : (
        <EditOrderForm
          orderId={order.id}
          policy={policy}
          merchants={merchants}
          zones={zones}
          initial={{
            version: String(order.version),
            merchantId: order.merchantId,
            barcode: order.barcode,
            externalRef: str(order.externalRef),
            customerName: order.customerName,
            phone: order.phone,
            phoneAlt: str(order.phoneAlt),
            address: order.address,
            zoneId: order.zoneId,
            city: str(order.city),
            notes: str(order.notes),
            codAmount: toDecimal(order.codAmount.toString()).toFixed(order.currency === "LBP" ? 0 : 2),
            currency: order.currency,
            feeOverride: "",
            reason: "",
            currentFee: formatMoney(toDecimal(order.deliveryFee.toString()), order.currency),
          }}
        />
      )}
    </PageBody>
  );
}
