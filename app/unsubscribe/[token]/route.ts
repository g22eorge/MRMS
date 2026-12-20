import { NextRequest, NextResponse } from "next/server";

import { readUnsubscribeToken } from "@/lib/campaigns/unsubscribe";
import { recordAudit } from "@/lib/audit/record";
import { clientIpFrom } from "@/lib/client-ip";
import { prisma } from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Stop campaign offers to one person (lib/campaigns/unsubscribe.ts). Opening
 * the link shows a button; only pressing it opts out, so a mail scanner that
 * opens every link cannot unsubscribe anyone by itself.
 */
function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem;color:#1a1a1a;line-height:1.5}button{font:inherit;padding:.6rem 1.1rem;border-radius:.4rem;border:0;background:#1a1a1a;color:#fff;cursor:pointer}</style></head>
<body><h1 style="font-size:1.25rem">${title}</h1>${body}</body></html>`;
  return new NextResponse(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

async function limited(req: NextRequest) {
  const ip = clientIpFrom(req.headers);
  return !(await checkRateLimit(`unsubscribe:${ip}`, { limit: 30, windowMs: 60_000 })).allowed;
}

async function businessName(orgId: string) {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } });
  return org?.name ?? "this business";
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (await limited(req)) return page("Please try again in a minute", "<p>Too many requests.</p>", 429);
  const { token } = await params;
  const who = readUnsubscribeToken(token);
  if (!who) return page("This link does not work", "<p>Copy the whole link from the email and try again.</p>", 404);
  const name = escape(await businessName(who.orgId));
  return page(
    `Stop offers from ${name}?`,
    `<p>You will stop getting offer emails and messages from ${name}. Receipts, invoices and updates on your own repairs still reach you.</p>
<form method="post"><button type="submit">Stop offers</button></form>`,
  );
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  if (await limited(req)) return page("Please try again in a minute", "<p>Too many requests.</p>", 429);
  const { token } = await params;
  const who = readUnsubscribeToken(token);
  if (!who) return page("This link does not work", "<p>Copy the whole link from the email and try again.</p>", 404);

  const now = new Date();
  const where = { id: who.id, orgId: who.orgId, campaignOptOutAt: null };
  const changed = who.kind === "client"
    ? await prisma.client.updateMany({ where, data: { campaignOptOutAt: now } })
    : await prisma.lead.updateMany({ where, data: { campaignOptOutAt: now } });
  if (changed.count > 0) {
    await recordAudit({
      orgId: who.orgId,
      entityType: who.kind === "client" ? "Client" : "Lead",
      entityId: who.id,
      action: "CAMPAIGN_OPT_OUT",
      summary: "Stopped offers from the link in a campaign email",
    }).catch((err) => console.error("[unsubscribe] audit failed:", err));
  }
  const name = escape(await businessName(who.orgId));
  return page("Done", `<p>You will not get offers from ${name} any more.</p>`);
}
