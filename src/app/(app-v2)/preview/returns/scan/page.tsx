import { redirect } from "next/navigation";

/** Same as the current screen: the returns scanner lives on the Returns page. */
export default function Preview() {
  redirect("/preview/returns");
}
