// Reads the live session to choose the guides for the person's role.
export const dynamic = "force-dynamic";

import { GuideList } from "@/components/help/GuideList";
import { guidesFor } from "@/lib/help/guides";
import { requireOrgSession } from "@/lib/org-context";

export const metadata = { title: "Help" };

export default async function HelpPage() {
  const { user } = await requireOrgSession();
  const guides = guidesFor({ role: user.role, permissions: user.permissions ?? [] });

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      {/* The page title comes from the app header. */}
      <p className="text-[0.875rem] text-[var(--ink-muted)]">Short step-by-step guides. Tap a guide to open it.</p>
      <GuideList guides={guides} />
    </section>
  );
}
