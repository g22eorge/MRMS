/**
 * onboarding-checklist.ts
 *
 * Derives onboarding step completion purely from existing data —
 * no extra DB table needed. Each step checks the actual state of the org.
 */

import { tradeWordsFor } from "@/lib/trades/words";
import { getOrgModules } from "@/lib/module-access";
import { canFollow, type LinkUser } from "@/lib/nav/page-guards";
import { getAiSettings } from "@/lib/ai-governance";
import { prisma } from "@/lib/prisma";

export type ChecklistStep = {
  id: string;
  title: string;
  description: string;
  href: string;
  cta: string;
  done: boolean;
};

export type OnboardingStatus = {
  show: boolean;       // false once all steps done or org is > 30 days old
  steps: ChecklistStep[];
  doneCount: number;
  totalCount: number;
};

/**
 * `viewer` is the person looking: a step whose page would turn them away is
 * left out, and the list is hidden when nothing left on it is theirs to do.
 * Without this, front desk and technicians were offered Branding and Set up
 * books, and both sent them back to the dashboard (link audit, 2026-12-08).
 */
export async function getOnboardingStatus(orgId: string, viewer?: LinkUser): Promise<OnboardingStatus> {
  const [org, userCount, jobCount, saleCount, invoiceCount, branding, modules, openingEntry, asked, ai] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: { createdAt: true, tradeKey: true },
    }),
    prisma.user.count({ where: { orgId, isActive: true } }),
    prisma.job.count({ where: { orgId } }),
    prisma.sale.count({ where: { orgId } }),
    prisma.invoice.count({ where: { orgId } }),
    prisma.documentBrandingSettings.findUnique({
      where: { orgId },
      select: { companyName: true, companyContacts: true },
    }),
    getOrgModules(orgId),
    // The starting position (lib/finance/opening-balances.ts) is the one thing
    // the books cannot learn from day-to-day work.
    prisma.journalEntry.findFirst({
      where: { orgId, status: "POSTED", reference: { startsWith: "opening:" } },
      select: { id: true },
    }),
    prisma.aiPromptLog.findFirst({ where: { orgId, feature: "AI_BUSINESS_COPILOT" }, select: { id: true } }),
    getAiSettings(orgId),
  ]);

  if (!org) return { show: false, steps: [], doneCount: 0, totalCount: 0 };
  // A business with a trade reads its own words (lib/trades).
  const words = { ...tradeWordsFor(org.tradeKey), repair: !org.tradeKey || org.tradeKey === "repair" };

  // Hide checklist for orgs older than 30 days.
  const ageMs = Date.now() - org.createdAt.getTime();
  const ageDays = ageMs / 86_400_000;

  const brandingConfigured =
    !!branding &&
    branding.companyName.trim().length > 0;

  const teamMemberAdded = userCount > 1;

  const steps: ChecklistStep[] = [
    {
      id: "workspace",
      title: "Create your workspace",
      description: "Your workspace is live and ready.",
      href: "/dashboard",
      cta: "Done",
      done: true, // always true — they got here
    },
    {
      id: "branding",
      title: "Set up your branding",
      description: "Add your business name, logo and contact details for your documents.",
      href: "/settings/branding",
      cta: "Set up branding",
      done: brandingConfigured,
    },
    {
      id: "team",
      title: "Invite a team member",
      description: `Add ${words.repair ? "a technician" : `${/^[aeiou]/.test(words.worker) ? "an" : "a"} ${words.worker}`}, front desk, or ops staff to your workspace.`,
      href: "/settings/users",
      cta: "Invite team",
      done: teamMemberAdded,
    },
    {
      id: "books",
      title: "Set up your books",
      description: "Enter the cash, bank, mobile money and stock you start with, so the books show the whole business.",
      href: "/finance/setup",
      cta: "Set up books",
      done: openingEntry !== null,
    },
    ...firstWorkStep(modules, { jobCount, saleCount, invoiceCount }, words.repair),
    // Last, because it answers from what the steps above recorded.
    // Left out where it could never be ticked off: switched off, or no record
    // kept of the questions asked.
    ...(modules.has("REPORTS") && ai.aiEnabled && ai.insightsEnabled && ai.allowPromptLogging ? [{
      id: "ask",
      title: "Ask Duukar a question",
      description: "Ask in plain words, like \u201cHow much have I collected today?\u201d",
      href: "/ai-insights",
      cta: "Ask a question",
      done: asked !== null,
    }] : []),
  ];

  const theirs = viewer ? steps.filter((step) => canFollow(step.href, viewer)) : steps;
  const doneCount = theirs.filter((s) => s.done).length;
  const allDone = doneCount === theirs.length;

  return {
    show: !allDone && ageDays <= 30,
    steps: theirs,
    doneCount,
    totalCount: theirs.length,
  };
}

/**
 * The last step is the business's first piece of real work, in a module it
 * has: a shop without repairs was told to create a job it had no page for.
 */
function firstWorkStep(
  modules: Set<string>,
  counts: { jobCount: number; saleCount: number; invoiceCount: number },
  repair = true,
): ChecklistStep[] {
  if (modules.has("JOBS")) {
    return [{
      id: "first-job",
      title: "Create your first job",
      description: repair ? "Log your first repair job to see the full workflow in action." : "Log your first job to see its stages in action.",
      href: "/jobs/new",
      cta: "Create job",
      done: counts.jobCount > 0,
    }];
  }
  if (modules.has("POS")) {
    return [{
      id: "first-sale",
      title: "Make your first sale",
      description: "Ring up a sale at the till to see stock, receipts and reports update.",
      href: "/pos",
      cta: "Open the till",
      done: counts.saleCount > 0,
    }];
  }
  if (modules.has("INVOICING")) {
    return [{
      id: "first-invoice",
      title: "Send your first invoice",
      description: "Create an invoice to see payments and reports update.",
      href: "/documents/invoices",
      cta: "Create invoice",
      done: counts.invoiceCount > 0,
    }];
  }
  return [];
}
