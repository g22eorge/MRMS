"use client";

import { useActionState, useTransition } from "react";
import { saveWhatsAppConfigAction, deleteWhatsAppConfigAction } from "@/app/(app)/settings/notifications/whatsapp/actions";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { useConfirm } from "@/components/shared/useConfirm";
/**
 * Only the non-secret identifiers. This is a Client Component, so whatever it
 * receives is serialised into the RSC payload embedded in the page HTML — and
 * it used to receive the whole OrgWhatsAppConfig, publishing the Meta access
 * token and the Africa's Talking API key in plain text to anyone who could view
 * source, read the browser cache, or capture a HAR. The UI already pretended
 * they were hidden ("leave blank to keep the existing token"); now they really
 * are, because they never leave the server.
 */
export type WhatsAppConfigPublic = {
  businessNumber: string;
  phoneNumberId: string;
  businessAccountId: string;
};

type Props = {
  orgId: string;
  current: WhatsAppConfigPublic | null;
};

type State = { ok: boolean; error?: string } | null;

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field = "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

export function WhatsAppConfigForm({ orgId, current }: Props) {
  const [saveState, saveAction, saving] = useActionState<State, FormData>(saveWhatsAppConfigAction, null);
  const [, startDelete] = useTransition();
  const [ask, confirmDialog] = useConfirm();

  return (
    <div className={cardClass}>
      <p className={cardHead}>{current ? "Connection details" : "Connect WhatsApp"}</p>
      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Copy these from your{" "}
          <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener noreferrer" className="underline hover:text-[var(--ink)]">
            Meta developer app
          </a>
          , under WhatsApp, API setup.
        </p>

        <form action={saveAction} className="space-y-3">
          <input type="hidden" name="orgId" value={orgId} />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="whatsapp-business-number" className={label}>
                Business number <span className="text-red-500">*</span>
              </label>
              <input
                id="whatsapp-business-number"
                aria-label="Business number"
                name="businessNumber"
                type="text"
                required
                defaultValue={current?.businessNumber ?? ""}
                className={field}
              />
            </div>

            <div>
              <label htmlFor="whatsapp-phone-number-id" className={label}>
                Phone number ID <span className="text-red-500">*</span>
              </label>
              <input
                id="whatsapp-phone-number-id"
                aria-label="Phone number ID"
                name="phoneNumberId"
                type="text"
                required
                defaultValue={current?.phoneNumberId ?? ""}
                className={field}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="whatsapp-access-token" className={label}>
                Access token {current ? null : <span className="text-red-500">*</span>}
              </label>
              <input
                id="whatsapp-access-token"
                aria-label="Access token"
                name="accessToken"
                type="password"
                required={!current}
                className={field}
              />
              {current && (
                <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">The saved token is never shown. Leave this empty to keep it, or type a new one to replace it.</p>
              )}
            </div>

            <div>
              <label htmlFor="whatsapp-business-account-id" className={label}>
                Business account ID (optional)
              </label>
              <input
                id="whatsapp-business-account-id"
                aria-label="Business account ID"
                name="businessAccountId"
                type="text"
                defaultValue={current?.businessAccountId ?? ""}
                className={field}
              />
            </div>
          </div>

          {saveState && !saveState.ok && (
            <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{saveState.error ?? "Not saved. Try again."}</p>
          )}
          {saveState?.ok && (
            <p role="status" className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">Saved. Reload the page to check the connection.</p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <SubmitButton bare disabled={saving} className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-50">
              {saving ? "Saving" : current ? "Save connection details" : "Connect WhatsApp"}
            </SubmitButton>

            {current && (
              <button
                type="button"
                onClick={async () => {
                  if (!(await ask({ title: "Disconnect WhatsApp?", description: "Clients stop getting WhatsApp messages until you connect it again.", confirmLabel: "Disconnect", variant: "danger" }))) return;
                  startDelete(async () => {
                    await deleteWhatsAppConfigAction();
                  });
                }}
                className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-4 py-2 text-[0.8125rem] font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400"
              >
                Disconnect
              </button>
            )}
          </div>
        </form>
      </div>
      {confirmDialog}
    </div>
  );
}
