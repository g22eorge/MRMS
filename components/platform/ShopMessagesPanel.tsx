import { Panel } from "@/components/platform/Panel";
import { PlannedWorkForm } from "@/components/platform/PlannedWorkForm";
import { DataTable } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { SHOP_MESSAGES, SHOP_MESSAGE_KEYS } from "@/lib/notifications/shop-messages";
import { shopMessageReach, shopMessagesOn } from "@/lib/notifications/shop-notices";

/** Duukar's own WhatsApp messages to businesses: one switch each. */
export async function ShopMessagesPanel({
  setMessage,
  sendPlannedWork,
}: {
  setMessage: (formData: FormData) => Promise<void>;
  sendPlannedWork: (formData: FormData) => Promise<void>;
}) {
  const [on, reach] = await Promise.all([shopMessagesOn(), shopMessageReach()]);
  return (
    <Panel
      id="shop-messages"
      title="WhatsApp to businesses"
      description="Switch one on only after Meta approves its wording. They go to each business's administrators, never to its clients."
      aside={<span className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{reach.withNumber} of {reach.businesses} have a number</span>}
      flush
    >
      <DataTable
        frameless
        rows={SHOP_MESSAGE_KEYS.map((key) => ({ key, on: on.has(key), ...SHOP_MESSAGES[key] }))}
        getRowKey={(m) => m.key}
        columns={[
          { key: "message", header: "Message", className: "font-semibold text-[var(--ink)]", cell: (m) => m.label },
          { key: "when", header: "Goes out", cell: (m) => m.when },
          { key: "state", header: "Now", cell: (m) => <StatusBadge tone={m.on ? "success" : "neutral"}>{m.on ? "On" : "Off"}</StatusBadge> },
          {
            key: "switch",
            header: "",
            align: "right",
            cell: (m) => (
              <form action={setMessage} className="flex justify-end">
                <input type="hidden" name="message" value={m.key} />
                <input type="hidden" name="on" value={String(!m.on)} />
                <SubmitButton variant="secondary" aria-label={`Switch ${m.on ? "off" : "on"}: ${m.label}`}>{m.on ? "Switch off" : "Switch on"}</SubmitButton>
              </form>
            ),
          },
        ]}
      />
      {on.has("PLANNED_WORK") ? (
        <div className="border-t border-[var(--line)] px-4 py-3">
          <PlannedWorkForm action={sendPlannedWork} businesses={reach.withNumber} />
        </div>
      ) : null}
    </Panel>
  );
}
