import { FoldSection } from "@/components/shared/FoldSection";
import { SubmitButton } from "@/components/ui/SubmitButton";
import type { NameTidy } from "@/lib/names/tidy";

/**
 * "Tidy names": records saved with names in capitals, lower case or repeated,
 * listed as they are and as they would be, each ticked. Unticking one keeps it
 * as it is. The same section on leads, clients and suppliers.
 */
export function NameTidySection({
  changes,
  action,
  noun,
  secondLine,
  dropsRepeatedCompany = false,
}: {
  changes: NameTidy[];
  action: (formData: FormData) => Promise<void>;
  /** What the records are, plural: "leads", "clients". */
  noun: string;
  /** What the second line is when it goes away: "No company", "No contact". */
  secondLine: string;
  /** Leads only: a company that repeats the name is dropped. */
  dropsRepeatedCompany?: boolean;
}) {
  if (changes.length === 0) return null;
  const singular = noun.replace(/s$/, "");
  return (
    <FoldSection
      always
      id="tidy-names"
      title={`Tidy ${singular} names`}
      hint={`${changes.length} ${changes.length === 1 ? singular : noun} written in capitals, lower case or with the name repeated`}
    >
      <form action={action} className="rounded-b-xl border border-t-0 border-[var(--line)] bg-[var(--panel)] p-4">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Each word starts with a capital and initials such as UNDP stay in capitals
          {dropsRepeatedCompany ? ", and a company that only repeats the name is dropped" : ""}. Untick any you want to
          keep as they are. New and edited {noun} are tidied as they are saved.
        </p>
        <div className="mt-3 max-h-[28rem] overflow-auto">
          <table className="w-full text-[0.8125rem]">
            <thead>
              <tr className="text-left text-[0.75rem] text-[var(--ink-muted)]">
                <th className="w-8 py-1 font-medium"><span className="sr-only">Tidy</span></th>
                <th className="py-1 font-medium">Now</th>
                <th className="py-1 font-medium">Becomes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {changes.map((change) => (
                <tr key={change.id}>
                  <td className="py-1.5 align-top">
                    <input
                      type="checkbox"
                      name="id"
                      value={change.id}
                      defaultChecked
                      aria-label={`Tidy ${change.before[0]}`}
                      className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                    />
                  </td>
                  <td className="py-1.5 pr-3 align-top text-[var(--ink-muted)]">
                    {change.before[0]}
                    {change.before[1] ? <span className="block text-[0.75rem]">{change.before[1]}</span> : null}
                  </td>
                  <td className="py-1.5 align-top">
                    <span className="font-semibold text-[var(--ink)]">{change.after[0]}</span>
                    {change.after[1] ? (
                      <span className="block text-[0.75rem] text-[var(--ink-muted)]">{change.after[1]}</span>
                    ) : change.before[1] ? (
                      <span className="block text-[0.75rem] text-[var(--ink-muted)]">{secondLine}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex justify-end">
          <SubmitButton size="sm" pendingLabel="Tidying…">Tidy ticked names</SubmitButton>
        </div>
      </form>
    </FoldSection>
  );
}
