// Where a current-design URL lives in the Midnight Logistics preview. Every staff screen, the
// merchant portal and the driver app have a preview twin at /preview + path; downloads,
// exports and the print manifest stay where they are.
const PREVIEWED = /^\/(dashboard|orders|warehouse|accounting|dispatch|drivers|employees|merchants|pickup|reports|returns|settings|portal|driver)(\/|$)/;
const STAY = [/^\/orders\/export/, /^\/orders\/import\/template/, /^\/reports\/export/, /^\/dispatch\/[^/]+\/manifest/];

/** The preview twin of `path` (pathname only), or null when it has none. */
export function previewPath(path: string): string | null {
  if (path === "/preview" || path.startsWith("/preview/")) return null;
  if (STAY.some((r) => r.test(path))) return null;
  if (path === "/dashboard") return "/preview";
  return PREVIEWED.test(path) ? `/preview${path}` : null;
}

/** Keeps an in-app URL inside the preview when `current` (the pathname now) is a preview page. */
export function withinPreview(current: string, href: string): string {
  if (!current.startsWith("/preview")) return href;
  const cut = href.search(/[?#]/);
  const twin = previewPath(cut < 0 ? href : href.slice(0, cut));
  return twin ? twin + (cut < 0 ? "" : href.slice(cut)) : href;
}

/** The current-design path for a preview pathname (for active-state checks in shared navs). */
export function stripPreview(pathname: string): string {
  return pathname.replace(/^\/preview(?=\/(portal|driver)(\/|$))/, "");
}
