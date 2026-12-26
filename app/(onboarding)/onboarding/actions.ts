"use server";

import { tradeOffersModule } from "@/lib/trades/modules";
import { starterPriceItems } from "@/lib/trades/workspace";
import { ensureMainBranch } from "@/lib/branches/scope";
import { redirect } from "next/navigation";
import { z } from "zod";
import { OrgModule } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { sanitizeText } from "@/lib/sanitize";
import { whatsappKey } from "@/lib/campaigns/rules";
import { sendShopNotice } from "@/lib/notifications/shop-notices";
import { signUpEmailCheckOn } from "@/lib/auth/sign-up-email-check";
import { getCurrentUserRole } from "@/lib/session";
import { sendWelcomeEmail } from "@/lib/email";
import { publicRequestFormFor } from "@/lib/repair-requests/public-form";
import { linkOriginForOrg } from "@/lib/org-links";
import { ALL_MODULES, signUpPlanForModules } from "@/lib/module-catalog";
import { initialSubscription } from "@/lib/billing/subscription";
import { documentCodesInUse, shortDocumentCode } from "@/lib/commercial/org-number";
import { heardFromOrNull } from "@/lib/heard-from";
import { zoneOrDefault } from "@/lib/zoned-time";
import { updateBranding } from "@/lib/document-branding";
import { tradesOfferedAtSignUp } from "@/lib/trades/release";
import { resolveTypedTrade } from "@/lib/trades/draft-trade";
import { giveNewTrade, newTradeBase, publicNewTrades } from "@/lib/trades/new-trade-server";
import { DEFAULT_TRADE_KEY } from "@/lib/trades/templates";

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

  // No workspace before the email is confirmed; the page asks for the code.
  if (signUpEmailCheckOn()) {
    const account = await prisma.user.findUnique({ where: { id: currentUser.id }, select: { emailVerified: true } });
    if (!account?.emailVerified) redirect("/onboarding");
  }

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

  const { businessName, slug, modules: pickedModules } = parsed.data;
  // Optional: Duukar's own messages about the account go to it.
  const phone = sanitizeText(String(formData.get("phone") ?? "")).trim().slice(0, 30);
  if (phone && !/^\d{10,15}$/.test(whatsappKey(phone) ?? "")) {
    return { error: "That WhatsApp number does not look right. Write it like 0772 123 456, or leave it empty." };
  }

  // Check slug uniqueness.
  const slugTaken = await prisma.organization.findUnique({ where: { slug } });
  if (slugTaken) {
    return { error: "That business name is already taken. Try a different one." };
  }

  // The trade picked at sign up, if it is one offered now; repair otherwise.
  // The business keeps it (owner, 2026-12-20).
  const pickedTrade = String(formData.get("tradeKey") ?? "");
  const offered = (await tradesOfferedAtSignUp()).map((t) => t.key);
  let tradeKey = offered.includes(pickedTrade) ? pickedTrade : DEFAULT_TRADE_KEY;
  // A new trade (lib/trades/new-trade): one made public, picked from the list,
  // or one typed under "Something else", which Ask Duukar sets up in its own
  // words, or finds already set up for an earlier business.
  let profileId: string | null = null;
  if (pickedTrade.startsWith("profile:")) {
    const id = pickedTrade.slice("profile:".length);
    if ((await publicNewTrades()).some((p) => p.id === id)) {
      profileId = id;
      tradeKey = "custom";
    }
  } else if (tradeKey === "custom") {
    const typed = String(formData.get("tradeName") ?? "").trim();
    const choice = typed ? await resolveTypedTrade(typed, offered).catch(() => null) : null;
    if (choice?.kind === "listed") tradeKey = choice.key;
    if (choice?.kind === "profile") profileId = choice.profileId;
  }
  // A new trade gets the modules of the listed trade it starts from.
  const moduleKey = profileId ? ((await newTradeBase(profileId)) ?? tradeKey) : tradeKey;
  // A module that does not fit the trade is never granted (lib/trades/modules).
  const modules = pickedModules.filter((m) => tradeOffersModule(moduleKey, m));
  if (modules.length === 0) return { fieldErrors: { modules: ["Select at least one module"] } };

  // The plan the trial is of, or the free plan.
  // This is stored on the org so billing knows what to charge after the trial.
  const recommendedPlan = signUpPlanForModules(modules);

  const created = await prisma.$transaction(async (tx) => {
    // Lock the user's row and look again, so two submissions at once cannot
    // each create a business for the same person.
    const locked = await tx.$queryRaw<Array<{ orgId: string | null }>>`
      SELECT "orgId" FROM "User" WHERE "id" = ${session.user.id} FOR UPDATE
    `;
    if (locked[0]?.orgId) return null;

    const org = await tx.organization.create({
      data: {
        name: businessName,
        slug,
        ...initialSubscription(recommendedPlan),
        // The browser's own zone, sent by the form. Anything unrecognised
        // falls back to the default in zoneOrDefault.
        timezone: zoneOrDefault(String(formData.get("timezone") ?? "")),
        heardFrom: heardFromOrNull(formData.get("heardFrom")),
        tradeKey,
        // Stock and money owed to suppliers are in the books from the first
        // day, and there is nothing yet to open them with (ADR-014).
        stockBooksFrom: new Date(),
        stockBooksOpenedAt: new Date(),
      },
    });

    // Every business has a main branch from the start (ADR-012).
    await ensureMainBranch(tx, org.id);

    await tx.user.update({
      where: { id: session.user.id },
      data: { orgId: org.id, role: "ADMIN", ...(phone ? { phone } : {}) },
    });

    // The organisation's branding row. Document numbers are unique across
    // tenants while counters are per tenant, so two must never share a code:
    // this one is the name's initials, numbered if another org has them, and
    // the slug if neither works. The admin can change it in Settings -> Branding.
    // One sign-up picks a code at a time: a second one waits here and then
    // sees the first one's code, so two new organisations cannot share one.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('new-organisation-document-code'))`;
    await updateBranding(
      org.id,
      {
        quotePrefix: shortDocumentCode(businessName, slug, await documentCodesInUse(tx)),
        // A new tenant starts blank apart from its own name. Blank prints
        // nothing, which is honest; another company's contact details on its
        // first quotation is not. updateBranding starts every new row blank.
        companyName: businessName,
        signatureCompanyLabel: `Signed by: ${businessName}`,
      },
      { tx, actorUserId: session.user.id },
    );

    // Grant only the modules the client selected.
    await tx.orgModuleGrant.createMany({
      data: modules.map((module) => ({ orgId: org.id, module })),
    });
    // A new trade's words, stages and questions, the business's own to edit.
    if (profileId) await giveNewTrade(tx, org.id, profileId);
    // The trade's starter price list, prices left for the business to fill.
    const starter = starterPriceItems(tradeKey);
    if (starter.length > 0) {
      await tx.orgPriceItem.createMany({ data: starter.map((row) => ({ ...row, orgId: org.id })) });
    }
    return org.id;
  });

  // The welcome email carries the business's own repair request form, when it has one.
  if (created) {
    void sendShopNotice(created, "ACCOUNT_READY");
    void publicRequestFormFor(created)
      .catch(() => null)
      .then((requestForm) =>
        sendWelcomeEmail({
          to: session.user.email,
          name: session.user.name,
          orgName: businessName,
          canAsk: modules.includes("REPORTS"),
          onFreePlan: recommendedPlan === "STARTER",
          origin: linkOriginForOrg(created) || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
          firstRecord: modules.includes("JOBS") ? "job" : "sale",
          requestForm,
        }),
      );
  }

  redirect("/dashboard");
}
