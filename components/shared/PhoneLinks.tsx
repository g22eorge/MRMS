import { callableNumbers } from "@/lib/phone";

/**
 * A phone field as call links: one per number in it, so a tap on a phone opens
 * the dialler and a click on a laptop hands it to whatever makes calls there.
 * A field that cannot be dialled ("345") is shown as typed, with no link.
 */
export function PhoneLinks({ phone }: { phone: string | null | undefined }) {
  const numbers = callableNumbers(phone);
  if (numbers.length === 0) {
    return <span className="text-[0.8125rem] tabular-nums text-[var(--ink-muted)]">{phone?.trim() || "—"}</span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {numbers.map((n) => (
        <a
          key={n.href}
          href={n.href}
          aria-label={`Call ${n.display}`}
          className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap text-[0.8125rem] font-medium tabular-nums text-[var(--accent)] hover:underline"
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z" />
          </svg>
          {n.display}
        </a>
      ))}
    </span>
  );
}
