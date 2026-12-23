import type { Prisma } from "@prisma/client";

import { can, type PermissionUser } from "@/lib/permissions";

/**
 * The expenses this person may see, on top of their branch (ADR-016): only
 * their own when they enter expenses without seeing the rest, and never a
 * salary unless salaries were given to them. Every list, total, file and
 * change of an expense for a person adds this.
 */
export function expenseScope(user: PermissionUser & { id: string }): Prisma.ExpenseWhereInput {
  return {
    ...(can.viewAllExpenses(user) ? {} : { createdById: user.id }),
    ...(can.viewSalaries(user) ? {} : { NOT: { category: "SALARIES" as const } }),
  };
}
