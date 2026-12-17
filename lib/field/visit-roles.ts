/**
 * Who can be sent on a field visit. Not outside technicians: a visit carries
 * the client's address and phone, which they must never receive (owner,
 * 2026-12-17, design review AL3c).
 */
export const VISIT_ROLES = ["TECH_FIELD", "TECHNICIAN_INTERNAL", "OPS", "OPERATIONS_MANAGER", "TECH_MANAGER", "MANAGER", "ADMIN"] as const;
