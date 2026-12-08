"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { assertOrgCanMutate } from "@/lib/org-write";
import { flashError } from "@/lib/flash";
import { notifyClientOfPortalReply } from "@/lib/notifications/portal-reply";

const PORTAL_REPLY_ROLES: string[] = ["ADMIN", "OPS", "FRONT_DESK"];

/** Staff replies to a client's portal message on a repair. */
export async function staffReplyRepairMessageAction(formData: FormData): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  const jobIdRaw = String(formData.get("jobId") ?? "").trim();
  // Same roles as the WhatsApp manual reply; never external technicians.
  if (!PORTAL_REPLY_ROLES.includes(user.role)) {
    redirect(flashError(jobIdRaw ? `/jobs/${encodeURIComponent(jobIdRaw)}` : "/jobs", "You do not have permission to reply to the client."));
  }
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const jobId = String(formData.get("jobId") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!jobId || body.length === 0) return;

  const job = await prisma.job.findFirst({ where: { id: jobId, orgId, ...branchWhere(user) }, select: { id: true, clientId: true } });
  if (!job) return;

  await prisma.repairMessage.create({
    data: {
      orgId,
      jobId: job.id,
      clientId: job.clientId,
      authorType: "STAFF",
      authorId: user.id,
      authorName: user.name ?? "Support",
      body: body.slice(0, 4000),
    },
  });

  // Tell the customer; the reply is saved either way, so a failed notice
  // (shown on the Messages tab) never loses it.
  await notifyClientOfPortalReply({ orgId, jobId: job.id, body: body.slice(0, 4000) }).catch((error) => {
    console.error("[portal-reply] could not notify the customer:", error);
  });

  revalidatePath(`/jobs/${jobId}`);
}
