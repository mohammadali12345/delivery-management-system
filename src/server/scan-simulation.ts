import "server-only";

/**
 * Simulated scans are allowed only outside production (`next dev`, tests). A
 * production build (`next build` / `next start`) always runs with
 * NODE_ENV=production, so this is never on there. Set SCAN_SIMULATION=off to
 * hide it locally as well.
 */
export function scanSimulationEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.SCAN_SIMULATION !== "off";
}
