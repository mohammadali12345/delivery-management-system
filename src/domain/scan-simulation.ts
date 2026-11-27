// Demo-only "Skip scan": records a normal scan for a package on the batch list, so
// the workflow can be tested without barcode hardware. The scan goes through the
// same engine, permissions and state transitions as a real one; only its `device`
// tag differs, so every simulated scan stays identifiable in the scan log.
export const SIMULATED_SCAN_DEVICE = "simulated-scan";
