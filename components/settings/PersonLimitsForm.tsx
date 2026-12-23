import { SubmitButton } from "@/components/ui/SubmitButton";
import type { PersonLimit } from "@/lib/permissions";

type Choice = { limit: PersonLimit; label: string; off: string; on: string; note?: string };

/** The six limits an administrator sets for one person (ADR-016). */
const CHOICES: Choice[] = [
  { limit: "hide_financials", label: "Financials", off: "As their role allows", on: "Hidden", note: "Totals, costs and reports. Not the price on a single job or invoice." },
  { limit: "own_expenses_only", label: "Expenses", off: "As their role allows", on: "Enter, and see only their own" },
  { limit: "can_view_salaries", label: "Salaries", off: "Hidden", on: "Can see" },
  { limit: "no_discounts", label: "Discounts and price changes", off: "As their role allows", on: "Not allowed" },
  { limit: "no_refunds", label: "Refunds and cancelling", off: "As their role allows", on: "Not allowed" },
  { limit: "no_exports", label: "Downloading lists and reports", off: "As their role allows", on: "Not allowed" },
];

export function PersonLimitsForm({ userId, limits, action, fieldClass, labelClass }: {
  userId: string;
  limits: string[];
  action: (formData: FormData) => Promise<void>;
  fieldClass: string;
  labelClass: string;
}) {
  return (
    <form action={action} className="space-y-3 px-4 py-3">
      <input type="hidden" name="userId" value={userId} />
      {CHOICES.map((choice) => (
        <div key={choice.limit} className="space-y-1">
          <label htmlFor={`limit-${choice.limit}`} className={labelClass}>{choice.label}</label>
          <select
            id={`limit-${choice.limit}`}
            name={choice.limit}
            defaultValue={limits.includes(choice.limit) ? "on" : "off"}
            className={`${fieldClass} max-w-xs`}
          >
            <option value="off">{choice.off}</option>
            <option value="on">{choice.on}</option>
          </select>
          {choice.note ? <p className="text-[0.8125rem] text-[var(--ink-muted)]">{choice.note}</p> : null}
        </div>
      ))}
      <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">Update</SubmitButton>
    </form>
  );
}
