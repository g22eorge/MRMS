"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { flashError } from "@/lib/flash";

const PORTAL_REPLY_ROLES: string[] = ["ADMIN", "OPS", "FRONT_DESK"];

/** Staff replies to a client's portal message on a repair. */
export async function staffReplyRepairMessageAction(formData: FormData): Promise<void> {
  const { user, orgId, org } = await requireOrgSession();
  const jobIdRaw = String(formData.get("jobId") ?? "").trim();
  // Same roles as the WhatsApp manual reply; never external technicians.
  if (!PORTAL_REPLY_ROLES.includes(user.role)) {
    redirect(flashError(jobIdRaw ? `/jobs/${encodeURIComponent(jobIdRaw)}` : "/jobs", "You do not have permission to reply to the client."));
  }
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const jobId = String(formData.get("jobId") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!jobId || body.length === 0) return;

  const job = await prisma.job.findFirst({ where: { id: jobId, orgId }, select: { id: true, clientId: true } });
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

  revalidatePath(`/jobs/${jobId}`);
}
