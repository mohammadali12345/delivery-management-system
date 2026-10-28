// Phone normalisation with Lebanon as the default region. Foreign numbers written
// with an international prefix are preserved, never rewritten as Lebanese.
import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export type NormalizedPhone = {
  /** E.164, e.g. +9613123456 */
  e164: string;
  /** Digits only, for wa.me links, e.g. 9613123456 */
  waDigits: string;
  /** Human display, e.g. +961 3 123 456 */
  display: string;
  country: string | undefined;
};

export class InvalidPhoneError extends Error {
  constructor(input: string) {
    super(`"${input}" is not a valid phone number`);
    this.name = "InvalidPhoneError";
  }
}

export function normalizePhone(input: string): NormalizedPhone {
  let raw = input.trim().replace(/[\s\-().]/g, "");
  if (raw.startsWith("00")) raw = `+${raw.slice(2)}`;
  // "961…" without plus, written by people copying from WhatsApp
  if (/^961\d{7,8}$/.test(raw)) raw = `+${raw}`;

  const parsed = parsePhoneNumberFromString(raw, "LB");
  if (!parsed || !parsed.isValid()) throw new InvalidPhoneError(input);
  return {
    e164: parsed.number,
    waDigits: parsed.number.replace(/^\+/, ""),
    display: parsed.formatInternational(),
    country: parsed.country,
  };
}

export function tryNormalizePhone(input: string): NormalizedPhone | null {
  try {
    return normalizePhone(input);
  } catch {
    return null;
  }
}
