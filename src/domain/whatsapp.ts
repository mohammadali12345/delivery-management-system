// WhatsApp click-to-chat (wa.me) links with prepared messages. Nothing is sent by
// the system: the link opens WhatsApp on the user's device with the text filled
// in, and the user decides whether to send it (rule R9: "initiated" only). No
// paid API is used.
import { formatMoney, type Currency } from "./money";
import { tryNormalizePhone } from "./phone";

/** wa.me link for a phone number (Lebanon by default), or null if the number is invalid. */
export function waLink(phone: string, text?: string): string | null {
  const p = tryNormalizePhone(phone);
  if (!p) return null;
  return `https://wa.me/${p.waDigits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

type OrderInfo = { trackingCode: string; customerName: string; codAmount: { toString(): string }; currency: Currency; merchantName: string };

export const WA_TEMPLATES = {
  /** Driver → customer before arriving. */
  onTheWay: (o: OrderInfo, company: string, driver: string) =>
    `Hello ${o.customerName}, this is ${driver} from ${company}. I am on my way with your order from ${o.merchantName} (${o.trackingCode}). Amount to pay on delivery: ${formatMoney(o.codAmount.toString(), o.currency)}. Please confirm you are available.`,
  /** Driver → customer after a failed attempt. */
  missedYou: (o: OrderInfo, company: string, driver: string) =>
    `Hello ${o.customerName}, this is ${driver} from ${company}. I tried to deliver your order from ${o.merchantName} (${o.trackingCode}) but could not reach you. When is a good time to deliver it?`,
  /** Staff → customer to confirm address and timing. */
  confirmDelivery: (o: OrderInfo, company: string) =>
    `Hello ${o.customerName}, ${company} here. We have your order from ${o.merchantName} (${o.trackingCode}), amount ${formatMoney(o.codAmount.toString(), o.currency)}. Could you confirm your address and when you are available?`,
  /** Staff → merchant about one order. */
  merchantOrderUpdate: (o: OrderInfo & { status: string }, company: string) =>
    `Hello ${o.merchantName}, ${company} update on order ${o.trackingCode} (${o.customerName}): ${o.status}.`,
  /** Staff → merchant: returned packages ready for handover. */
  merchantReturnsReady: (merchant: string, count: number, company: string) =>
    `Hello ${merchant}, ${company} here. ${count} returned package${count === 1 ? " is" : "s are"} ready to be handed back to you. When can we bring ${count === 1 ? "it" : "them"}?`,
} as const;
