import { loadOrgTrade } from "@/lib/trades/org-trade";
import { loadPortalWords } from "@/lib/trades/org-trade";
import { clientStatusLabel } from "@/lib/trades/client-words";
import Link from "next/link";

import { requirePortalSession } from "@/lib/portal-auth";
import { requirePortalSection } from "@/lib/portal/sections";
import { prisma } from "@/lib/prisma";
import { PortalHeader } from "@/components/portal/PortalHeader";
import { icontains } from "@/lib/db/search";
import { shownDeviceName } from "@/lib/jobs/device-name";

export const dynamic = "force-dynamic";

export default async function PortalRepairsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; submitted?: string }>;
}) {
  const { portalUser, client, org, accessibleClients } = await requirePortalSession();
  const sections = await requirePortalSection(org.id, "repairs");
  const tradeStages = (await loadOrgTrade(org.id).catch(() => null))?.stages ?? null;
  const { q, submitted } = await searchParams;
  const query = (q ?? "").trim();

  // Requests submitted via the portal that staff haven't turned into a job yet.
  const pending = await prisma.repairRequest.findMany({
    where: { orgId: org.id, clientId: client.id, linkedJobId: null, requestStatus: { notIn: ["REJECTED", "CONVERTED_TO_JOB"] } },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, requestNumber: true, brand: true, model: true, deviceType: true, createdAt: true },
  });

  // Scoped to this customer's org + client only.
  const jobs = await prisma.job.findMany({
    where: {
      orgId: org.id,
      clientId: client.id,
      ...(query
        ? {
            OR: [
              { jobNumber: icontains(query) },
              { brand: icontains(query) },
              { model: icontains(query) },
              { serialOrImei: icontains(query) },
            ],
          }
        : {}),
    },
    orderBy: { receivedAt: "desc" },
    take: 100,
    select: { id: true, jobNumber: true, status: true, stageKey: true, brand: true, model: true, serialOrImei: true, receivedAt: true },
  });

  const companyName = client.organization || client.fullName;

  // The business's word for its jobs (lib/trades): repairs, or jobs.
  const portalWords = await loadPortalWords(org.id);
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <PortalHeader worksLabel={portalWords.Works} orgName={org.name} userName={portalUser.name} role={portalUser.role} company={companyName} active="repairs" accounts={accessibleClients} activeClientId={client.id} sections={[...sections]} />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-black text-[var(--ink)]">{portalWords.Works}</h1>
        {/* The repair request form books a device; other trades book with the business. */}
        {portalWords.work === "repair" ? (
          <Link href="/portal/repairs/new" className="btn-premium inline-flex min-h-10 items-center rounded-lg px-3 text-[0.8125rem] text-white">
            Submit a repair
          </Link>
        ) : null}
      </div>

      {submitted ? (
        <div className="mb-3 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] text-emerald-700 dark:text-emerald-300">
          Request submitted — {org.name}&rsquo;s team will confirm and open your repair shortly.
        </div>
      ) : null}

      {pending.length > 0 ? (
        <div className="mb-3 overflow-hidden rounded-xl border border-amber-400/30 bg-amber-500/5">
          <p className="border-b border-amber-400/20 px-4 py-2 text-[0.6875rem] font-bold text-amber-700 dark:text-amber-300">Awaiting review ({pending.length})</p>
          <ul>
            {pending.map((r) => (
              <li key={r.id} className="flex items-center justify-between px-4 py-2.5 text-[0.8125rem]">
                <div>
                  <span className="mono font-semibold text-[var(--ink)]">{r.requestNumber}</span>
                  <span className="ml-2 text-[var(--ink-muted)]">{shownDeviceName(r.brand, r.model) || r.deviceType.replaceAll("_", " ")}</span>
                </div>
                <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[0.6875rem] font-semibold text-amber-700 dark:text-amber-300">Pending review</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <form method="GET" className="mb-3">
        <input
          name="q"
          aria-label={`Search your ${portalWords.works}`}
          defaultValue={query}
          placeholder={portalWords.work === "repair" ? "Search by job number, device, or serial…" : "Search by job number"}
          className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50"
        />
      </form>

      <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        {jobs.length === 0 ? (
          <p className="px-4 py-10 text-center text-[0.8125rem] text-[var(--ink-muted)]">
            {query ? `No ${portalWords.works} match your search.` : `No ${portalWords.works} on record yet.`}
          </p>
        ) : (
          <ul>
            {jobs.map((job) => (
              <li key={job.id} className="border-b border-[var(--line)]/60 last:border-0">
                <Link href={`/portal/repairs/${job.id}`} className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--panel-strong)]/40">
                  <div className="min-w-0">
                    <span className="mono block whitespace-nowrap text-[0.8125rem] font-semibold text-[var(--ink)]">{job.jobNumber}</span>
                    <span className="block text-[0.8125rem] text-[var(--ink-muted)]">
                      {portalWords.work === "repair" ? shownDeviceName(job.brand, job.model) || "Device" : job.model || portalWords.item}
                      {job.serialOrImei ? <span className="text-[0.6875rem]"> · {job.serialOrImei}</span> : null}
                    </span>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--panel-strong)] px-2.5 py-0.5 text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
                    {clientStatusLabel(tradeStages, job)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
