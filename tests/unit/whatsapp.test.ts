import { describe, expect, it } from "vitest";
import { waLink, WA_TEMPLATES } from "@/domain/whatsapp";

describe("WhatsApp click-to-chat links", () => {
  it("formats Lebanese numbers for wa.me without the plus sign", () => {
    expect(waLink("03 123 456")).toBe("https://wa.me/9613123456");
    expect(waLink("+961 71 123 456")).toBe("https://wa.me/96171123456");
    expect(waLink("0096176123456")).toBe("https://wa.me/96176123456");
  });

  it("keeps foreign numbers foreign and refuses invalid ones", () => {
    expect(waLink("+33 6 12 34 56 78")).toBe("https://wa.me/33612345678");
    expect(waLink("12")).toBeNull();
  });

  it("URL-encodes the prepared message", () => {
    const text = WA_TEMPLATES.confirmDelivery({ trackingCode: "DL-000001", customerName: "Rana & Co", codAmount: "45.5", currency: "USD", merchantName: "Shop" }, "Relay");
    const link = waLink("03 123 456", text)!;
    expect(link.startsWith("https://wa.me/9613123456?text=")).toBe(true);
    expect(decodeURIComponent(link.split("?text=")[1]!)).toBe(text);
    expect(text).toContain("$45.50");
    expect(link).not.toContain(" ");
  });
});
