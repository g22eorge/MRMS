import "server-only";
import { cookies, headers } from "next/headers";
import { clientIpFrom } from "@/lib/client-ip";
import { prisma } from "@/lib/prisma";
import {
  phoneTailMatches,
  STATUS_PASS_MAX_AGE_SECONDS,
  statusPassCookieName,
  statusPassValue,
} from "@/lib/public-status-access";
import { checkRateLimit } from "@/lib/rate-limit";

export type UnlockResult = "ok" | "wrong" | "wait";

/**
 * Check a job number and the last four digits of its phone number, and on a
 * match give this browser the pass for that job. Shared by the lock on a job's
 * own status page and the "Track your repair" form at /status.
 */
export async function unlockJobStatus(jobNumber: string, digits: string): Promise<UnlockResult> {
  // Four digits is ten thousand guesses: a handful per address, and per job
  // whatever address they come from.
  const ip = clientIpFrom(await headers());
  const byIp = await checkRateLimit(`status-unlock:${ip}`, { limit: 10, windowMs: 15 * 60_000 });
  const byJob = await checkRateLimit(`status-unlock-job:${jobNumber.toLowerCase()}`, { limit: 10, windowMs: 60 * 60_000 });
  if (!byIp.allowed || !byJob.allowed) return "wait";

  const job = jobNumber
    ? await prisma.job.findUnique({
        where: { jobNumber },
        select: { id: true, client: { select: { phone: true } } },
      })
    : null;
  // The same answer for a job that does not exist as for wrong digits.
  if (!job || !phoneTailMatches(job.client?.phone, digits)) return "wrong";

  (await cookies()).set(statusPassCookieName(job.id), statusPassValue(job.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/status",
    maxAge: STATUS_PASS_MAX_AGE_SECONDS,
  });
  return "ok";
}
