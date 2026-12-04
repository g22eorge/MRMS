import { documentsNavForRole } from "@/lib/documents/routes";
import { PAGE_GUARDS, type AccessUser } from "@/lib/nav/page-guards";
import { orderedNavForRole } from "@/lib/nav/sidebar-model";

export { PAGE_GUARDS, ownDocumentsOnly, ownSalesWorkOnly, type AccessUser } from "@/lib/nav/page-guards";

/**
 * Who may open a page that the menu links to: everyone the page's own rule
 * admits (lib/nav/page-guards) and everyone the menu lists the page for.
 * tests/unit/menu-links-open.test.ts asks both for every role.
 *
 * Opening a page is not permission to change what is on it: each write keeps
 * its own check (can.manageIntake, can.createInvoices, can.voidInvoices, ...).
 */
function menuLists(href: string, user: AccessUser): boolean {
  return (
    orderedNavForRole(user.role, user.permissions ?? []).some((item) => item.href === href) ||
    documentsNavForRole(user.role).some((item) => item.href === href)
  );
}

export function canOpenPage(href: string, user: AccessUser): boolean {
  const guard = PAGE_GUARDS[href];
  if (!guard) return false;
  return guard(user) || menuLists(href, user);
}
