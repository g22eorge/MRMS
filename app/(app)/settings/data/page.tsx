export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";

import { DeleteWorkspaceForm } from "@/components/settings/DeleteWorkspaceForm";
import { ImportForm } from "@/components/settings/ImportForm";
import { EIS_ORG_ID } from "@/lib/org";
import { requireOrgSession } from "@/lib/org-context";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { DOCUMENT_LINK_DAYS } from "@/lib/documents/share-link";

import { cancelDocumentLinksAction, importClientsAction, importProductsAction, requestWorkspaceDeletionAction } from "./actions";

const CLIENT_TEMPLATE = "data:text/csv;charset=utf-8," + encodeURIComponent("Name,Phone,Email,Company,Address\nJane Akello,0772123456,jane@example.com,Akello Traders,Kampala Road\n");
const PRODUCT_TEMPLATE = "data:text/csv;charset=utf-8," + encodeURIComponent("Name,Code,Barcode,Cost,Price,Wholesale price,Quantity,Category\nUSB-C cable 1m,,,8000,15000,12000,24,Cables\n");

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

/**
 * Getting data in and out of a workspace: bring clients and products in from a
 * spreadsheet, download everything, or close the workspace for good.
 */
export default async function SettingsDataPage({ searchParams }: { searchParams: Promise<{ linksCancelled?: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  if (user.role !== "ADMIN") redirect("/settings/profile");
  const { linksCancelled } = await searchParams;

  return (
    <div className="max-w-3xl space-y-4">
      <ImportForm
        title="Import clients"
        columns="Name and Phone are needed. Email, Company and Address are optional."
        templateHref={CLIENT_TEMPLATE}
        action={importClientsAction}
      />
      <ImportForm
        title="Import products"
        columns="Name is needed. Code, Barcode, Cost, Price, Wholesale price, Quantity and Category are optional."
        templateHref={PRODUCT_TEMPLATE}
        action={importProductsAction}
      />

      <section className={cardClass}>
        <h2 className={cardHead}>Download everything</h2>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">One file with all your records. Passwords and sign-in details are left out.</p>
          <a href="/api/workspace/export" className="btn-premium-secondary inline-flex h-9 items-center rounded-lg px-4 text-[0.8125rem] font-semibold">
            Download my data
          </a>
        </div>
      </section>

      <section className={cardClass}>
        <h2 className={cardHead}>Document links</h2>
        <div className="space-y-3 px-4 py-3">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            Links to quotations, invoices and receipts sent to clients open for {DOCUMENT_LINK_DAYS} days. If one went to the wrong person, cancel them all here.
            Links you send after this keep working.
          </p>
          {linksCancelled ? <p role="status" className="text-[0.8125rem] font-semibold text-[var(--ink)]">Every link sent so far is cancelled.</p> : null}
          <form action={cancelDocumentLinksAction}>
            <ConfirmSubmitButton
              message="Cancel every document link sent so far? Clients who open an old link will be asked to request a new one."
              className="btn-premium-secondary inline-flex h-9 items-center rounded-lg px-4 text-[0.8125rem] font-semibold"
            >
              Cancel all document links
            </ConfirmSubmitButton>
          </form>
        </div>
      </section>

      {orgId !== EIS_ORG_ID ? (
        <section className={cardClass}>
          <h2 className={cardHead}>Close this workspace</h2>
          <div className="space-y-3 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              Everyone is signed out straight away and the data is deleted within 30 days. Download it first. This cannot be undone once the data is gone.
            </p>
            <DeleteWorkspaceForm orgName={org.name ?? ""} action={requestWorkspaceDeletionAction} />
          </div>
        </section>
      ) : null}
    </div>
  );
}
