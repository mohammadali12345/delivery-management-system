import { redirect } from "next/navigation";

/** The visual lab served its purpose: Midnight Logistics is now the preview itself. */
export default function VisualLab() {
  redirect("/preview");
}
