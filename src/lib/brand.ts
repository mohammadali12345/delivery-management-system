// Product name shown in the interface. "Relay" is a placeholder until the client's
// brand is supplied (OPEN_QUESTIONS #16); set NEXT_PUBLIC_PRODUCT_NAME to change it.
// The company name on documents comes from Settings → Company.
export const PRODUCT_NAME = process.env.NEXT_PUBLIC_PRODUCT_NAME?.trim() || "Relay";
