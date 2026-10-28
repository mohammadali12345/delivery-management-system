import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { orderFormOptions } from "@/server/modules/orders/queries";
import { PageBody, PageHeader } from "@/components/app/page";
import { Kbd } from "@/components/ui/primitives";
import { OrderFormClient } from "./order-form-client";

export const metadata = { title: "New order" };

export default async function NewOrderPage() {
  const actor = await requirePermission("orders.create");
  const { merchants, zones } = await orderFormOptions();
  return (
    <PageBody className="max-w-[1100px]">
      <PageHeader
        title="New order"
        description="Quick entry from a merchant invoice. Merchant and area stay selected between orders."
        actions={
          <div className="hidden items-center gap-3 text-[12px] text-muted md:flex">
            <span className="inline-flex items-center gap-1"><Kbd>Ctrl</Kbd><Kbd>Enter</Kbd> save & next</span>
            <span className="inline-flex items-center gap-1"><Kbd>Esc</Kbd> clear</span>
          </div>
        }
      />
      <OrderFormClient merchants={merchants} zones={zones} canOverrideFee={hasPermission(actor.role, "orders.edit_financial")} />
    </PageBody>
  );
}
