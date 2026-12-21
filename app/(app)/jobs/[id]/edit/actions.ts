"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { assertOrgCanMutate } from "@/lib/org-write";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { jobHistoryWrite } from "@/lib/audit/record";
import { DEVICE_TYPES, SERVICE_LABEL } from "@/lib/jobs/intake-options";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { cleanIntakeAnswers, missingIntakeAnswer } from "@/lib/trades/intake";
import type { Prisma } from "@prisma/client";

const editSchema = z.object({
  id: z.string().min(1),
  deviceType: z.enum(["PHONE_ANDROID", "PHONE_IPHONE", "TABLET", "WINDOWS_PC", "MAC", "OTHER"]),
  serviceType: z.enum(["HARDWARE", "SOFTWARE", "BOTH"]),
  accessories: z.string().optional(),
  physicalNotes: z.string().optional(),
  softwareLicenseAttested: z.boolean(),
  brand: z.string().min(1),
  model: z.string().min(1),
  serialOrImei: z.string().optional(),
  issueDescription: z.string().min(5),
  technicianNotes: z.string().optional(),
  returnTo: z.string().optional(),
});

export async function updateJobEditAction(formData: FormData) {
  const { user: currentUser, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: currentUser.role, userAccessMode: currentUser.accessMode, kind: "GENERAL" });
  if (currentUser.role === "TECHNICIAN_EXTERNAL" || currentUser.role === "FRONT_DESK") {
    return { error: "Forbidden" };
  }

  // A business in another trade edits its own intake answers; the device
  // fields follow from them as on New job (NewJobStepper's withDetails).
  const orgTrade = await loadOrgTrade(orgId);
  const tradeFields = orgTrade.stages ? orgTrade.template.intakeFields ?? [] : [];
  let tradeAnswers: Record<string, string> | null = null;
  let derived: { brand: string; model: string; serialOrImei: string } | null = null;
  if (tradeFields.length > 0) {
    const raw: Record<string, unknown> = {};
    for (const field of tradeFields) raw[field.key] = formData.get(`answer_${field.key}`) ?? undefined;
    tradeAnswers = cleanIntakeAnswers(orgTrade.template, raw);
    const missing = missingIntakeAnswer(orgTrade.template, tradeAnswers);
    if (missing) return { error: missing };
    const item = orgTrade.template.words.item;
    const first = tradeFields.find((f) => f.required);
    const idField = orgTrade.template.identifierField;
    derived = {
      brand: item,
      model: (first ? tradeAnswers[first.key] ?? "" : "").trim() || item,
      serialOrImei: idField ? (tradeAnswers[idField] ?? "").trim() : "",
    };
  }

  const parsed = editSchema.safeParse({
    id: String(formData.get("id") ?? ""),
    deviceType: String(formData.get("deviceType") ?? ""),
    serviceType: String(formData.get("serviceType") || "HARDWARE"),
    accessories: String(formData.get("accessories") ?? ""),
    physicalNotes: String(formData.get("physicalNotes") ?? ""),
    softwareLicenseAttested: formData.get("softwareLicenseAttested") === "true",
    brand: derived?.brand ?? String(formData.get("brand") ?? ""),
    model: derived?.model ?? String(formData.get("model") ?? ""),
    serialOrImei: derived?.serialOrImei ?? String(formData.get("serialOrImei") ?? ""),
    issueDescription: String(formData.get("issueDescription") ?? ""),
    technicianNotes: String(formData.get("technicianNotes") ?? ""),
    returnTo: String(formData.get("returnTo") ?? ""),
  });

  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { error: field === "issueDescription" ? "Say a little more about the problem." : field ? `Check ${String(field)}.` : "Check the form." };
  }

  // Tenant scope: only ever load/write a job in the caller's own org.
  const existing = await prisma.job.findFirst({ where: { id: parsed.data.id, orgId, ...branchWhere(currentUser) } });
  if (!existing) {
    return { error: "Job not found" };
  }

  if (currentUser.role === "TECHNICIAN_INTERNAL" && existing.assignedToId !== currentUser.id) {
    return { error: "Forbidden" };
  }

  // The rule New job applies: software work needs the client's licence.
  const licenceGiven = existing.softwareLicenseAttested || parsed.data.softwareLicenseAttested;
  if (parsed.data.serviceType !== "HARDWARE" && !licenceGiven) {
    return { error: "Confirm the client has a licence for the software." };
  }

  await prisma.job.updateMany({
    where: { id: parsed.data.id, orgId },
    data: {
      deviceType: parsed.data.deviceType,
      serviceType: parsed.data.serviceType,
      ...(parsed.data.softwareLicenseAttested ? { softwareLicenseAttested: true } : {}),
      accessories: sanitizeOptionalText(parsed.data.accessories),
      physicalNotes: sanitizeOptionalText(parsed.data.physicalNotes),
      brand: sanitizeText(parsed.data.brand),
      model: sanitizeText(parsed.data.model),
      serialOrImei: sanitizeOptionalText(parsed.data.serialOrImei),
      issueDescription: sanitizeText(parsed.data.issueDescription),
      technicianNotes: sanitizeOptionalText(parsed.data.technicianNotes),
      // Kept: anything else saved with the answers (an insurer's approval).
      ...(tradeAnswers
        ? {
            intakeDetails: {
              ...Object.fromEntries(
                Object.entries((existing.intakeDetails ?? {}) as Record<string, unknown>).filter(([key]) => !tradeFields.some((f) => f.key === key)),
              ),
              ...tradeAnswers,
            } as Prisma.InputJsonValue,
          }
        : {}),
    },
  });

  await jobHistoryWrite(prisma, {
      orgId,
      jobId: parsed.data.id,
      userId: currentUser.id,
      action: "JOB_EDITED",
      detail: JSON.stringify({
        deviceType: DEVICE_TYPES.find((t) => t.value === parsed.data.deviceType)?.label ?? parsed.data.deviceType,
        serviceType: SERVICE_LABEL[parsed.data.serviceType] ?? parsed.data.serviceType,
        brand: parsed.data.brand,
        model: parsed.data.model,
        serialOrImei: parsed.data.serialOrImei,
      }),
    });

  revalidatePath(`/jobs/${parsed.data.id}`);
  revalidatePath("/jobs");

  const safeReturnTo =
    parsed.data.returnTo &&
    parsed.data.returnTo.startsWith("/") &&
    !parsed.data.returnTo.startsWith("//") &&
    !parsed.data.returnTo.startsWith("/\\")
      ? parsed.data.returnTo
      : `/jobs/${parsed.data.id}`;

  return { success: true, redirectTo: safeReturnTo };
}
