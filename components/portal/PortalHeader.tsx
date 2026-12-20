import Link from "next/link";

import { portalLogoutAction, switchPortalClientAction } from "@/app/(portal)/portal/actions";

import { SubmitButton } from "@/components/ui/SubmitButton";
const ROLE_LABEL: Record<string, string> = {
  ORG_ADMIN: "Organization Administrator",
  IT_OFFICER: "IT Officer",
  MEMBER: "Member",
};

type Account = { id: string; fullName: string; organization: string | null };

export function PortalHeader({
  orgName,
  userName,
  role,
  company,
  active,
  accounts = [],
  activeClientId,
  sections,
  worksLabel = "Repairs",
}: {
  /** What the business's jobs are called in the menu: Repairs, or Jobs for a trade. */
  worksLabel?: string;
  orgName: string;
  userName: string;
  role: string;
  company: string;
  active?: "dashboard" | "repairs" | "documents" | "complaints";
  accounts?: Account[];
  activeClientId?: string;
  /** The sections the business's modules switch on (finding 64); all when not given. */
  sections?: readonly ("repairs" | "documents" | "complaints")[];
}) {
  const shows = (key: "repairs" | "documents" | "complaints") => !sections || sections.includes(key);
  const link = (href: string, label: string, key: "dashboard" | "repairs" | "documents" | "complaints") => (
    <Link
      href={href}
      className={`inline-flex min-h-10 items-center whitespace-nowrap rounded-lg px-2.5 text-[0.8125rem] font-semibold transition ${
        active === key ? "bg-[var(--panel-strong)] text-[var(--ink)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
      }`}
    >
      {label}
    </Link>
  );

  // The account it acts for, when that is not simply the person.
  const actingFor = company && company !== userName ? company : null;

  return (
    <div className="mb-4 space-y-2 border-b border-[var(--line)] pb-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.6875rem] font-bold text-[var(--accent)]">{orgName} · Client portal</p>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            <span className="font-semibold text-[var(--ink)]">{userName}</span>
            {actingFor ? <> · {actingFor}</> : null} · {ROLE_LABEL[role] ?? role}
          </p>
          {accounts.length > 1 ? (
            <form action={switchPortalClientAction} className="mt-1.5 flex items-center gap-1.5">
              <label htmlFor="f-clientId" className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">Acting for</label>
              <select id="f-clientId"
                name="clientId"
                defaultValue={activeClientId}
                className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.75rem] font-semibold text-[var(--ink)] outline-none"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.organization ? `${a.organization} — ${a.fullName}` : a.fullName}</option>
                ))}
              </select>
              <SubmitButton bare className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-2 py-1 text-[0.75rem] font-semibold text-[var(--accent)]">Switch</SubmitButton>
            </form>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Link
            href="/portal/change-password"
            className="inline-flex min-h-10 items-center whitespace-nowrap rounded-lg px-2 text-[0.75rem] font-semibold text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
          >
            Change password
          </Link>
          <form action={portalLogoutAction}>
            <SubmitButton bare className="min-h-10 whitespace-nowrap rounded-lg border border-[var(--line)] px-2.5 text-[0.75rem] font-semibold hover:bg-[var(--panel-strong)]">
              Sign out
            </SubmitButton>
          </form>
        </div>
      </div>
      {/* One row: on a phone it scrolls sideways rather than wrapping. */}
      <nav aria-label="Client portal" className="-mx-1 flex items-center gap-1 overflow-x-auto px-1">
        {link("/portal/dashboard", "Dashboard", "dashboard")}
        {shows("repairs") ? link("/portal/repairs", worksLabel, "repairs") : null}
        {shows("documents") ? link("/portal/documents", "Documents", "documents") : null}
        {shows("complaints") ? link("/portal/complaints", "Complaints", "complaints") : null}
      </nav>
    </div>
  );
}
