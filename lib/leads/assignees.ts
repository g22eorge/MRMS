import type { Prisma } from "@prisma/client";

import { SALES_ROLES } from "@/lib/permissions";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";

/**
 * Who a lead may be given to: someone still at work who can work leads (the
 * same people `can.createLeads` admits). A lead carries a customer's phone
 * number and email, so it never goes to an external technician, and it is no
 * use to someone who cannot open the leads page.
 */
export function leadAssigneeWhere(orgId: string): Prisma.UserWhereInput {
  return {
    orgId,
    ...CAN_BE_GIVEN_WORK,
    role: { not: "TECHNICIAN_EXTERNAL" },
    AND: [
      {
        OR: [
          { role: { in: SALES_ROLES } },
          { permissionGrants: { some: { permission: "can_create_leads" } } },
          { groupMemberships: { some: { group: { orgId, permissions: { some: { permission: "can_create_leads" } } } } } },
        ],
      },
    ],
  };
}
