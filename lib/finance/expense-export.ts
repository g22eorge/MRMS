/**
 * Which expenses a month's export lists: the ones paid in the month and the
 * ones recorded in it that are still unpaid. The expenses page counts both in
 * "This Month", so an export of paid rows alone came out smaller than the
 * figure above the button.
 */
export function expenseExportWhere(orgId: string, month: { start: Date; end: Date }) {
  return {
    orgId,
    // A voided expense was never spent.
    voidedAt: null,
    OR: [
      { paidAt: { gte: month.start, lte: month.end } },
      { paidAt: null, createdAt: { gte: month.start, lte: month.end } },
    ],
  };
}

export function expenseExportStatus(expense: { paidAt: Date | null }): "Paid" | "Unpaid" {
  return expense.paidAt ? "Paid" : "Unpaid";
}
