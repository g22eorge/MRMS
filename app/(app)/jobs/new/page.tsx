// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { pageAdmits } from "@/lib/nav/page-guards";
import { redirect } from "next/navigation";

import { NewJobStepper } from "@/components/jobs/NewJobStepper";
import { prisma } from "@/lib/prisma";
import { getCurrentUserRole } from "@/lib/session";
import { readFailed } from "@/lib/read-failed";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { repeatOrderAnswers } from "@/lib/trades/intake";

export default async function NewJobPage({
  searchParams,
}: {
  searchParams: Promise<{ clientId?: string; repeat?: string }>;
}) {
  const { user } = await getCurrentUserRole();
  if (!pageAdmits("/jobs/new", user)) {
    redirect("/jobs");
  }

  // Started from a client or a job that already names the customer. The id is
  // read from the URL but never trusted: the client is fetched scoped to the
  // caller's own org, so a pasted or stale id from another tenant simply finds
  // nothing. A miss falls back to the normal search flow rather than erroring —
  // a bad link should cost a search, not a dead page.
  const { clientId, repeat } = await searchParams;
  const presetClient =
    clientId && user.orgId
      ? await prisma.client
          .findFirst({
            where: { id: clientId, orgId: user.orgId },
            select: { id: true, fullName: true, phone: true, email: true, organization: true, tradeDetails: true },
          })
          .catch(readFailed("(app)/jobs/new/page.tsx", null))
      : null;

  // A trade other than repair books in its own kind of item (lib/trades).
  const template = user.orgId ? (await loadOrgTrade(user.orgId)).template : null;
  const trade =
    template?.intakeFields
      ? {
          item: template.words.item,
          items: template.words.items,
          fields: template.intakeFields,
          identifierField: template.identifierField,
        }
      : null;

  // A repeat order (from a job's Repeat this order): the earlier job's answers,
  // read inside the caller's own business and for the same client only.
  const repeatJob =
    repeat && trade && presetClient && user.orgId
      ? await prisma.job
          .findFirst({ where: { id: repeat, orgId: user.orgId, clientId: presetClient.id }, select: { intakeDetails: true } })
          .catch(readFailed("(app)/jobs/new/page.tsx", null))
      : null;
  const repeatAnswers = repeatJob && trade ? repeatOrderAnswers(trade.fields, repeatJob.intakeDetails) : null;

  return (
    <div className="space-y-4">
      <NewJobStepper receivedByName={user.name} presetClient={presetClient} trade={trade} repeatAnswers={repeatAnswers} />
    </div>
  );
}
