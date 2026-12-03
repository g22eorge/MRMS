"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { OrgModule } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { getCurrentUserRole } from "@/lib/session";
import { sendWelcomeEmail } from "@/lib/email";
import { ALL_MODULES, recommendPlanForModules } from "@/lib/module-access";
import { TRIAL_DAYS } from "@/lib/billing-access";
import { defaultDocumentCodeForSlug } from "@/lib/commercial/org-number";
import { zoneOrDefault } from "@/lib/zoned-time";
import { updateBranding } from "@/lib/document-branding";

const schema = z.object({
  businessName: z.string().min(2, "Business name must be at least 2 characters").max(100),
  slug: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/, "Slug can only contain lowercase letters, numbers, and hyphens"),
  modules: z.array(z.nativeEnum(OrgModule)).min(1, "Select at least one module"),
});

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 50);
}

export type CreateOrgState = {
  error?: string;
  fieldErrors?: { businessName?: string[]; slug?: string[]; modules?: string[] };
};

export async function createOrganization(
  _prev: CreateOrgState,
  formData: FormData,
): Promise<CreateOrgState> {
  // The same door as the page: an inactive account, one still holding a
  // temporary password, or one on the wrong deployment does not get this far.
  const { session, user: currentUser } = await getCurrentUserRole();
  if (currentUser.orgId) redirect("/dashboard");

  const modulesRaw = formData.getAll("module") as string[];
  const businessNameRaw = formData.get("businessName") as string;

  const raw = {
    businessName: businessNameRaw,
    slug: toSlug(businessNameRaw ?? ""),
    modules: modulesRaw.length > 0 ? modulesRaw : ALL_MODULES,
  };

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const { businessName, slug, modules } = parsed.data;

  // Check slug uniqueness.
  const slugTaken = await prisma.organization.findUnique({ where: { slug } });
  if (slugTaken) {
    return { error: "That business name is already taken. Try a different one." };
  }

  // Determine the plan tier that satisfies all selected modules.
  // This is stored on the org so billing knows what to charge after the trial.
  const recommendedPlan = recommendPlanForModules(modules);

  const trialEndsAt = new Date();
  trialEndsAt.setDate(trialEndsAt.getDate() + TRIAL_DAYS);

  const created = await prisma.$transaction(async (tx) => {
    // Lock the user's row and look again, so two submissions at once cannot
    // each create a business for the same person.
    const locked = await tx.$queryRaw<Array<{ orgId: string | null }>>`
      SELECT "orgId" FROM "User" WHERE "id" = ${session.user.id} FOR UPDATE
    `;
    if (locked[0]?.orgId) return false;

    const org = await tx.organization.create({
      data: {
        name: businessName,
        slug,
        trialEndsAt,
        billingStatus: "TRIALING",
        plan: recommendedPlan,
        // The browser's own zone, sent by the form. Anything unrecognised
        // falls back to the default in zoneOrDefault.
        timezone: zoneOrDefault(String(formData.get("timezone") ?? "")),
      },
    });

    await tx.user.update({
      where: { id: session.user.id },
      data: { orgId: org.id, role: "ADMIN" },
    });

    // The organisation's branding row. The document code comes from the slug,
    // which is globally unique: document numbers are unique across tenants
    // while counters are per tenant, so two must never share a code. The admin
    // can shorten it in Settings -> Branding.
    await updateBranding(
      org.id,
      {
        quotePrefix: defaultDocumentCodeForSlug(slug),
        // A new tenant starts blank apart from its own name. Blank prints
        // nothing, which is honest; another company's contact details on its
        // first quotation is not. updateBranding starts every new row blank.
        companyName: businessName,
        signatureCompanyLabel: `Signed by: ${businessName}`,
      },
      tx,
    );

    // Grant only the modules the client selected.
    await tx.orgModuleGrant.createMany({
      data: modules.map((module) => ({ orgId: org.id, module })),
    });
    return true;
  });

  if (created) void sendWelcomeEmail(session.user.email, session.user.name, businessName);

  redirect("/dashboard");
}
