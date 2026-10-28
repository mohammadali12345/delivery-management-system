import { z } from "zod";

export const BARCODE_RE = /^[A-Za-z0-9][A-Za-z0-9\-_.#/]{2,63}$/;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));

export const CreateOrderSchema = z.object({
  merchantId: z.string().min(1, "Choose a merchant"),
  barcode: z.string().trim().regex(BARCODE_RE, "3–64 characters: letters, digits, - _ . # /"),
  externalRef: optionalText(64),
  customerName: z.string().trim().min(2, "Enter the recipient's name").max(120),
  // Format is checked by the phone normaliser so all field errors surface together.
  phone: z.string().trim().min(1, "Enter a phone number").max(32),
  phoneAlt: optionalText(32),
  address: z.string().trim().min(4, "Enter the delivery address").max(300),
  zoneId: z.string().min(1, "Choose an area"),
  city: optionalText(80),
  codAmount: z.string().trim().min(1, "Enter the COD amount"),
  currency: z.enum(["USD", "LBP"]),
  feeOverride: optionalText(20),
  notes: optionalText(500),
});
export type CreateOrderInput = z.input<typeof CreateOrderSchema>;
