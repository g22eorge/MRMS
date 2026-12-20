import Link from "next/link";

import { redirect } from "next/navigation";
import { loadPortalWords } from "@/lib/trades/org-trade";
import { requirePortalSession } from "@/lib/portal-auth";
import { requirePortalSection } from "@/lib/portal/sections";
import { PortalHeader } from "@/components/portal/PortalHeader";
import { SubmitForm } from "./SubmitForm";

export const dynamic = "force-dynamic";

export default async function NewPortalRepairPage() {
  const { portalUser, client, org, accessibleClients } = await requirePortalSession();
  const sections = await requirePortalSection(org.id, "repairs");
  const companyName = client.organization || client.fullName;

  // The business's word for its jobs (lib/trades): repairs, or jobs. The
  // request form books a device, so only a repair business offers it.
  const portalWords = await loadPortalWords(org.id);
  if (portalWords.work !== "repair") redirect("/portal/repairs");
  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <PortalHeader worksLabel={portalWords.Works} orgName={org.name} userName={portalUser.name} role={portalUser.role} company={companyName} active="repairs" accounts={accessibleClients} activeClientId={client.id} sections={[...sections]} />

      <Link href="/portal/repairs" className="inline-flex min-h-10 items-center text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">← All repairs</Link>

      <div className="mb-3 mt-2">
        <h1 className="text-lg font-black text-[var(--ink)]">Submit a repair</h1>
      </div>

      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
        <SubmitForm />
      </div>
    </div>
  );
}
