"use client";

import { platformLabelClass, platformSelectClass } from "@/components/platform/Panel";
import { submitAfterConfirm, useConfirm } from "@/components/shared/useConfirm";
import { SubmitButton } from "@/components/ui/SubmitButton";

/** Tells every business about planned work, and asks first: it cannot be called back. */
export function PlannedWorkForm({ action, businesses }: { action: (formData: FormData) => void | Promise<void>; businesses: number }) {
  const [ask, dialog] = useConfirm();
  const field = `${platformSelectClass} w-full`;
  return (
    <>
      <form action={action} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="work-day" className={platformLabelClass}>Day of the work</label>
            <input id="work-day" type="date" name="day" required className={field} />
          </div>
          <div>
            <label htmlFor="work-from" className={platformLabelClass}>From</label>
            <input id="work-from" type="time" name="from" required className={field} />
          </div>
          <div>
            <label htmlFor="work-to" className={platformLabelClass}>To</label>
            <input id="work-to" type="time" name="to" required className={field} />
          </div>
        </div>
        <SubmitButton
          onClick={submitAfterConfirm(ask, {
            title: "Tell every business?",
            description: `This sends a WhatsApp to the administrators of ${businesses} business${businesses === 1 ? "" : "es"}. You cannot take it back.`,
            confirmLabel: "Send",
            variant: "default",
          })}
        >
          Send
        </SubmitButton>
      </form>
      {dialog}
    </>
  );
}
