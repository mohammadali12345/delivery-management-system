import { redirect } from "next/navigation";

/** Returns are scanned inside a driver check-in or a merchant handover, started from /returns. */
export default function ReturnScanPage() {
  redirect("/returns");
}
