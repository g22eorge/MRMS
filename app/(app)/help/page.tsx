// Reads the live session to choose the guides for the person's role.
export const dynamic = "force-dynamic";

import { GuideList } from "@/components/help/GuideList";
import { guidesFor } from "@/lib/help/guides";
import { guidesInTradeWords } from "@/lib/help/trade-guides";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { requireOrgSession } from "@/lib/org-context";

export const metadata = { title: "Help" };

export default async function HelpPage() {
  const { user, orgId } = await requireOrgSession();
  // A business in another trade reads the guides in its own words.
  const guides = guidesInTradeWords(guidesFor({ role: user.role, permissions: user.permissions ?? [] }), await loadScreenWords(orgId));

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      {/* The page title comes from the app header. */}
      <GuideList guides={guides} />
    </section>
  );
}
