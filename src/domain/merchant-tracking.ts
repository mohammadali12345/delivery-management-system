// What a merchant may see of an order's history. The internal timeline holds
// staff names, free-text notes, reassignments and finance steps; merchants get a
// curated, plain-language subset only. Anything not listed here is hidden.

type Event = { type: string; note: string | null; createdAt: Date };
export type MerchantStep = { at: Date; title: string; kind: "create" | "status" | "custody" | "finance" };

const STEPS: Record<string, { title: string | ((e: Event) => string); kind: MerchantStep["kind"] }> = {
  CREATED: { title: "Order registered", kind: "create" },
  VALIDATED: { title: "Order accepted", kind: "status" },
  REJECTED: { title: "Order not accepted", kind: "status" },
  EDITED: { title: "Order details updated", kind: "status" },
  AMOUNTS_EDITED: { title: "Amounts updated", kind: "status" },
  VOIDED: { title: "Order cancelled before pickup", kind: "status" },
  PICKED_UP: { title: "Collected from you", kind: "custody" },
  RECEIVED: { title: "Received and checked at our warehouse", kind: "custody" },
  FOUND: { title: "Received and checked at our warehouse", kind: "custody" },
  LOADED: { title: "Out for delivery", kind: "custody" },
  DISPATCHED: { title: "Out for delivery", kind: "custody" },
  ATTEMPT_FAILED: { title: (e) => `Delivery attempt — ${reasonOf(e.note)}`, kind: "status" },
  ATTEMPTED: { title: "Delivery attempt — customer not reached", kind: "status" },
  POSTPONED: { title: (e) => `Delivery postponed${dateOf(e.note)}`, kind: "status" },
  DELIVERED: { title: "Delivered to the customer", kind: "custody" },
  DELIVERY_CORRECTED: { title: "Delivery record corrected — still out for delivery", kind: "custody" },
  CANCELLED: { title: "Cancelled — will be returned to you", kind: "status" },
  CHECKED_IN: { title: "Back at our warehouse for another attempt", kind: "custody" },
  RETURN_RECEIVED: { title: "Returned package back at our warehouse", kind: "custody" },
  READY_FOR_MERCHANT: { title: "Ready to be handed back to you", kind: "custody" },
  RETURNED_TO_MERCHANT: { title: "Handed back to you", kind: "custody" },
  MISSING: { title: "Being located by our team", kind: "custody" },
  LOST: { title: "Declared lost — our team will contact you", kind: "status" },
  ADVANCE_APPROVED: { title: "Included in an approved advance", kind: "finance" },
};

/** Driver-selected reasons are fixed phrases (safe to show); free text after " — " is dropped. */
function reasonOf(note: string | null) {
  const r = (note ?? "").split(" — ")[0]!.replace(/\s*\(recorded by .*\)$/, "").trim();
  return r || "customer not reached";
}

function dateOf(note: string | null) {
  const m = note?.match(/^Until (\d{4}-\d{2}-\d{2})/);
  return m ? ` to ${m[1]}` : "";
}

export function merchantTracking(events: Event[]): MerchantStep[] {
  const out: MerchantStep[] = [];
  for (const e of events) {
    const step = STEPS[e.type];
    if (!step) continue;
    const title = typeof step.title === "function" ? step.title(e) : step.title;
    // Collapse identical consecutive steps (e.g. a custody move and its status event).
    const prev = out[out.length - 1];
    if (prev && prev.title === title && Math.abs(prev.at.getTime() - e.createdAt.getTime()) < 60_000) continue;
    out.push({ at: e.createdAt, title, kind: step.kind });
  }
  return out;
}
