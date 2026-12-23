"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";

import { branchForNewRecord } from "@/lib/branches/scope";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { orgDb } from "@/lib/db";
import { findRecentDuplicate } from "@/lib/dedup";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { flash } from "@/lib/flash";
import { assertModule } from "@/lib/module-access";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { checkPlanLimit } from "@/lib/plan-limits";

async function nextSaleNumber(db: ReturnType<typeof orgDb>, orgId: string) {
  return nextUniversalNumber(orgId, "SAL", {
    // Whole business on purpose: sale numbers are unique across branches.
    taken: async (candidate) =>
      Boolean(await db.sale.findFirst({ where: { saleNumber: candidate }, select: { id: true } })),
  });
}

/** Open a new sale at the till: from the sales list, or straight after the last one. */
export async function createSaleAction() {
  const { user: _u2, orgId: _orgId2, org } = await requireOrgSession();
  await assertModule(_orgId2, "POS");
  assertOrgCanMutate({ access: org.access, userRole: _u2.role, userAccessMode: _u2.accessMode, kind: "GENERAL" });
  const db = orgDb(_orgId2);
  if (!canOpenPage("/pos", _u2)) redirect("/dashboard");

  // Double-submit guard: a double-tap on "New Sale" would open two empty tills.
  // Reuse the just-created empty draft (nothing is lost — it has no items yet).
  const recentEmpty = await findRecentDuplicate(db.sale, {
    createdById: _u2.id,
    status: "OPEN",
    totalAmount: 0,
  });
  if (recentEmpty) redirect(`/pos/${recentEmpty.id}`);

  const saleLimit = await checkPlanLimit(_orgId2, "salesPerMonth");
  if (!saleLimit.allowed) redirect("/pos?error=" + encodeURIComponent(saleLimit.reason));

  const saleNumber = await nextSaleNumber(db, _orgId2);
  // Seed VAT intent from the org default so a sale only charges VAT when the
  // org has opted in (Settings -> Branding -> VAT). Cashiers can still flip it
  // per-sale on the sale page.
  const branding = await getDocumentBrandingSettings(_orgId2);
  // Currency is set from the org: the till rejects non-base sales, so the
  // schema default would strand non-UGX orgs as unpayable.
  // Sale numbers allocate read-max-then-create: retry on collision instead
  // of 500ing on concurrent taps.
  // A sale belongs to the branch of whoever opens it (ADR-012).
  const branchId = await branchForNewRecord(db, _orgId2, _u2);
  let sale: { id: string } | null = null;
  for (let attempt = 0; attempt < 3 && !sale; attempt += 1) {
    const numbered = attempt === 0 ? saleNumber : await nextSaleNumber(db, _orgId2);
    try {
      sale = await db.sale.create({
        data: {
          orgId: _orgId2,
          branchId,
          saleNumber: numbered,
          status: "OPEN",
          currency: org.baseCurrency,
          taxApplicable: branding.vatDefaultApplicable,
          createdById: _u2.id,
        },
        select: { id: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 2) continue;
      throw error;
    }
  }
  if (!sale) redirect("/pos?error=" + encodeURIComponent("Could not number the new sale. Please try again."));

  revalidatePath("/pos");
  redirect(flash(`/pos/${sale.id}`, "Sale created"));
}
