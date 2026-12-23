import { NextResponse } from "next/server";

import {
  buildCommandPaletteQuickActions,
  filterCommandPaletteActions,
} from "@/lib/command-palette/quick-actions";
import { searchCommandPalette } from "@/lib/command-palette/search";
import { requireOrgSession } from "@/lib/org-context";
import { loadOrgTrade } from "@/lib/trades/org-trade";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { user, orgId, session } = await requireOrgSession();
  const permissionUser = { role: user.role, permissions: user.permissions, branchId: user.branchId };

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);

  const orgTrade = await loadOrgTrade(orgId);
  const trade = orgTrade.stages ? { item: orgTrade.template.words.item, module: orgTrade.template.words.module } : null;
  const allActions = buildCommandPaletteQuickActions(permissionUser, trade);
  const actions = filterCommandPaletteActions(allActions, q);
  const results =
    q.length >= 2
      ? await searchCommandPalette({
          orgId,
          userId: session.user.id,
          user: permissionUser,
          q,
        })
      : [];

  return NextResponse.json({ actions, results });
}
