"use server";
import { tidyClientNames } from "@/lib/names/tidy";

import { JobStatus, Prisma, type SoftwareInstallerSource } from "@prisma/client";
import { z } from "zod";

import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { dialledPhone, normalizePhoneForStorage, phoneLookupVariants } from "@/lib/phone";
import { clientDisplayName } from "@/lib/client-name";
import { ISSUE_TOO_SHORT, MAX_DEVICES, NAME_MISSING, PHONE_MISSING, clientProblems, issueTooShort, receivedDateProblem, repeatsSerial, wouldRename } from "@/lib/jobs/intake-rules";
import { WRONG_EMAIL, isEmailOrEmpty } from "@/lib/repairs/request-slip";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { checkJobLimit } from "@/lib/plan-limits";
import { rateLimit } from "@/lib/rate-limit";
import { jobVatDefault } from "@/lib/commercial/vat";
import { notifyClientJobCreated, notifyJobCreated } from "@/lib/notifications";
import { jobHistoryWrite } from "@/lib/audit/record";
import { branchForNewRecord } from "@/lib/branches/scope";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { cancelServiceRemindersFor } from "@/lib/trades/reminders";
import { KEPT_ON } from "@/lib/trades/intake";
import { answersKeptOnClient, cleanIntakeAnswers, missingIntakeAnswer, type IntakeAnswers } from "@/lib/trades/intake";

const deviceSchema = z
  .object({
  deviceType: z.enum([
    "PHONE_ANDROID",
    "PHONE_IPHONE",
    "TABLET",
    "WINDOWS_PC",
    "MAC",
    "OTHER",
  ]),
  brand: z.string().min(1),
  model: z.string().min(1),
  serialOrImei: z.string().optional(),
  accessories: z.string().optional(),
  physicalNotes: z.string().optional(),
  serviceType: z.enum(["HARDWARE", "SOFTWARE", "BOTH"]).optional(),
  softwareOsInstall: z.boolean().optional(),
  softwareDriversUpdates: z.boolean().optional(),
  softwareDataBackupRestore: z.boolean().optional(),
  softwareAccountSetup: z.boolean().optional(),
  softwarePerformanceTune: z.boolean().optional(),
  softwareThirdPartyApps: z.boolean().optional(),
  softwareRequestedNotes: z.string().optional(),
  softwareLicenseAttested: z.boolean().optional(),
  softwareInstallerSource: z
    .enum([
      "CLIENT_PROVIDED_INSTALLER",
      "CLIENT_ACCOUNT_LOGIN",
      "COMPANY_LICENSE",
      "OPEN_SOURCE",
      "OTHER",
    ])
    .optional()
    .or(z.literal("")),
  softwareInstallerSourceNote: z.string().optional(),
  issueDescription: z.string().refine((v) => !issueTooShort(v), ISSUE_TOO_SHORT),
  /** Answers to the trade's intake questions (lib/trades); absent for repair. */
  details: z.record(z.string(), z.string().max(500)).optional(),
  })
  .superRefine((value, ctx) => {
    const serviceType = value.serviceType ?? "HARDWARE";
    if (serviceType !== "HARDWARE" && !value.softwareLicenseAttested) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Software jobs require license attestation.",
        path: ["softwareLicenseAttested"],
      });
    }
  });

const newJobSchema = z.object({
  fullName: z.string().trim().min(2, NAME_MISSING),
  phone: z.string().trim().min(1, PHONE_MISSING),
  email: z.string().refine(isEmailOrEmpty, WRONG_EMAIL).optional(),
  organization: z.string().optional(),
  devicesJson: z.string().min(2),
  receivedAt: z.string().optional(),
  /** The existing client the form is showing. */
  clientId: z.string().optional(),
  /** The existing client whose name the person chose to change. */
  renameClientId: z.string().optional(),
});

function parseDevices(devicesJson: string) {
  let raw: unknown;
  try {
    raw = JSON.parse(devicesJson);
  } catch {
    return { ok: false as const, error: "Invalid devices payload" };
  }

  const parsed = z.array(deviceSchema).min(1).max(MAX_DEVICES).safeParse(raw);
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid device details" };
  }
  return { ok: true as const, devices: parsed.data };
}

// Not exported: every export of a "use server" file is callable from a browser
// with any arguments (finding 89).
async function generateJobNumber(orgId: string) {
  // Universal numbering: TAG-JOB-YYMM-NNN, monthly atomic counter.
  // Legacy numbers stay grandfathered; the taken check only guards the
  // shared-tag edge where two orgs could compose the same string.
  return nextUniversalNumber(orgId, "JOB", {
    taken: async (candidate) =>
      Boolean(await prisma.job.findFirst({ where: { jobNumber: candidate }, select: { id: true } })),
  });
}

export async function createJobAction(
  _prevState: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null; created?: string[] }> {
  try {
    const { session, user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "JOBS");

    // Billing enforcement: suspended orgs are read-only.
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    if (!can.createJob(user)) {
      return { error: "You cannot create jobs." };
    }

    const rl = await rateLimit.jobCreate(orgId);
    if (!rl.allowed) {
      return { error: "Too many jobs created in a short period. Please wait a moment and try again." };
    }

    const jobLimit = await checkJobLimit(orgId);
    if (!jobLimit.allowed) {
      return { error: jobLimit.reason };
    }

    const raw = Object.fromEntries(formData.entries());
    const parsed = newJobSchema.safeParse(raw);

    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Invalid form values" };
    }

    // Everything is checked before anything is saved: a refused job used to
    // leave its client behind.
    const parsedDevices = parseDevices(parsed.data.devicesJson);
    if (!parsedDevices.ok) {
      return { error: parsedDevices.error };
    }
    const devices = parsedDevices.devices;
    const serials = devices.map((device) => sanitizeOptionalText(device.serialOrImei));
    if (devices.some((_, i) => repeatsSerial(serials, i))) {
      // A trade names its own identifier: a plate, a bill of lading.
      const trade = await loadOrgTrade(orgId);
      const idField = trade.template.identifierField ? trade.template.intakeFields?.find((f) => f.key === trade.template.identifierField) : undefined;
      return {
        error: trade.stages
          ? `Two of the ${trade.template.words.items} have the same ${(idField?.label ?? "number").toLowerCase()}.`
          : "Two of the devices have the same serial number or IMEI.",
      };
    }
    const dateProblem = receivedDateProblem(parsed.data.receivedAt);
    if (dateProblem) return { error: dateProblem };
    const receivedAt = parsed.data.receivedAt ? new Date(parsed.data.receivedAt) : new Date();

    // Match on the canonical number as well as the literal one. The unique index
    // is over the stored string, so "+256772006344" and "0772006344" were two
    // different clients — which is how the same customer ends up with a split
    // job history, statement and receivables. Care already carries three such
    // pairs. New records store the canonical form; legacy rows still match on
    // what they hold, so this never creates a second row for someone we can find.
    const rawPhone = sanitizeText(parsed.data.phone);
    const canonicalPhone = dialledPhone(rawPhone) ?? normalizePhoneForStorage(rawPhone);
    // Every spelling, 07... included, either way round (finding 80).
    const holdsNumber = { orgId, phone: { in: [...new Set([canonicalPhone, ...phoneLookupVariants(rawPhone)])] } };
    const shown = { id: true, fullName: true, organization: true } as const;
    // Two records can hold one number in different spellings: the one the
    // person picked is the one the job is for.
    const existingClient =
      (parsed.data.clientId
        ? await prisma.client.findFirst({ where: { ...holdsNumber, id: parsed.data.clientId }, select: shown })
        : null)
      ?? (await prisma.client.findFirst({ where: holdsNumber, orderBy: { createdAt: "asc" }, select: shown }));

    const problem = Object.values(clientProblems({ fullName: parsed.data.fullName, phone: rawPhone, email: parsed.data.email ?? "" }, Boolean(existingClient)))[0];
    if (problem) return { error: problem };

    // Writes stay org-scoped, and blank contact fields never erase stored
    // ones — only values the user actually typed carry over.
    const incomingEmail = sanitizeOptionalText(parsed.data.email);
    const names = tidyClientNames({
      fullName: sanitizeText(parsed.data.fullName),
      organization: sanitizeOptionalText(parsed.data.organization),
    });
    const incomingOrg = names.organization;
    if (existingClient && wouldRename(existingClient, names) && parsed.data.renameClientId !== existingClient.id) {
      return {
        error: can.viewClientInfo(user)
          ? `That number belongs to ${clientDisplayName(existingClient)}. Go back to Client and choose which client this is.`
          : "That number belongs to another client. Check it.",
      };
    }

    const openStatuses = [
      "RECEIVED",
      "DIAGNOSING",
      "REFERRED",
      "IN_EXTERNAL_REPAIR",
      "WAITING_FOR_PARTS",
      "RETURNED_FROM_EXTERNAL",
      "AWAITING_APPROVAL",
      "IN_REPAIR",
      "READY_FOR_PICKUP",
    ] as JobStatus[];

    // Every serial is checked before anything is created. Only a client we
    // already have can have an open job.
    for (let i = 0; existingClient && i < devices.length; i += 1) {
      const preSerial = sanitizeOptionalText(devices[i]?.serialOrImei);
      if (!preSerial) continue;
      const preDup = await prisma.job.findFirst({
        where: {
          orgId,
          clientId: existingClient.id,
          serialOrImei: preSerial,
          status: { in: openStatuses },
        },
        select: { id: true, jobNumber: true },
      });
      if (preDup) {
        return { error: `An open job already exists for this device serial/IMEI: ${preDup.jobNumber}` };
      }
    }

    let clientId: string;
    if (existingClient) {
      // Intake books a repair; it does not edit the client (design review
      // AA4b). The one change it makes is a rename someone asked for.
      if (parsed.data.renameClientId === existingClient.id) {
        await prisma.client.updateMany({
          where: { id: existingClient.id, orgId },
          data: {
            fullName: names.fullName,
            ...(incomingEmail ? { email: incomingEmail } : {}),
            ...(incomingOrg ? { organization: incomingOrg } : {}),
          },
        });
      }
      clientId = existingClient.id;
    } else {
      const created = await prisma.client.create({
        data: {
          orgId,
          fullName: names.fullName,
          phone: canonicalPhone,
          email: incomingEmail,
          organization: incomingOrg,
        },
        select: { id: true },
      });
      clientId = created.id;
    }

    // VAT follows the business default (owner 2026-12-08).
    const vatApplicable = await jobVatDefault(prisma, orgId);
    const createdJobs: Array<{ id: string; jobNumber: string }> = [];
    // A job belongs to the branch of whoever books it in (ADR-012).
    const branchId = await branchForNewRecord(prisma, orgId, user);
    // The business's trade (lib/trades): its first stage, and its own intake
    // questions in place of the device form. Repair has neither.
    const orgTrade = await loadOrgTrade(orgId);
    const tradeIntake = orgTrade.template.intakeFields !== null;
    const answersByDevice: IntakeAnswers[] = devices.map((d) => (tradeIntake ? cleanIntakeAnswers(orgTrade.template, d.details) : {}));
    if (tradeIntake) {
      for (const answers of answersByDevice) {
        const missing = missingIntakeAnswer(orgTrade.template, answers);
        if (missing) return { error: missing };
      }
    }
    const keptOnClient: IntakeAnswers = {};

    for (let i = 0; i < devices.length; i += 1) {
      const device = devices[i];
      const serial = sanitizeOptionalText(device.serialOrImei);
      if (serial) {
        const dup = await prisma.job.findFirst({
          where: {
            orgId,
            clientId: clientId,
            serialOrImei: serial,
            status: { in: openStatuses },
          },
          select: { id: true, jobNumber: true },
        });
        if (dup) {
          return { error: `An open job already exists for this device serial/IMEI: ${dup.jobNumber}` };
        }
      }

    // Device info is written to both the Device relation and denormalized Job fields.
    // The Device relation is the canonical source; the Job fields are kept in sync for
    // the screens that read the job directly.
    let deviceId: string | null = null;
    // Reuse the existing Device for a returning unit (same org + serial/IMEI) so
    // repair history accumulates on one record instead of spawning a new Device
    // every visit. Only dedup when a serial/IMEI was actually captured.
    const existingDevice = serial
      ? await prisma.device.findFirst({ where: { orgId, serialOrImei: serial }, select: { id: true } })
      : null;
    const deviceData = {
      clientId: clientId,
      deviceType: device.deviceType,
      brand: sanitizeText(device.brand),
      model: sanitizeText(device.model),
      accessories: sanitizeOptionalText(device.accessories),
      physicalNotes: sanitizeOptionalText(device.physicalNotes),
    };
    if (existingDevice) {
      await prisma.device.updateMany({ where: { id: existingDevice.id, orgId }, data: deviceData });
      deviceId = existingDevice.id;
    } else {
      const createdDevice = await prisma.device.create({
        data: { orgId, serialOrImei: serial, ...deviceData },
        select: { id: true },
      });
      deviceId = createdDevice.id;
    }

    let job: { id: string; jobNumber: string } | null = null;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const jobNumber = await generateJobNumber(orgId);
      try {
        const serviceType = device.serviceType ?? "HARDWARE";
        const softwareRequestedNotes = sanitizeOptionalText(device.softwareRequestedNotes);
        const softwareInstallerSourceNote = sanitizeOptionalText(device.softwareInstallerSourceNote);

        const rawInstallerSource = (device as { softwareInstallerSource?: unknown }).softwareInstallerSource;
        const allowedInstallerSources = new Set<SoftwareInstallerSource>([
          "CLIENT_PROVIDED_INSTALLER",
          "CLIENT_ACCOUNT_LOGIN",
          "COMPANY_LICENSE",
          "OPEN_SOURCE",
          "OTHER",
        ]);
        const normalizedInstallerSource =
          typeof rawInstallerSource === "string" && allowedInstallerSources.has(rawInstallerSource as SoftwareInstallerSource)
            ? (rawInstallerSource as SoftwareInstallerSource)
            : undefined;

        const softwareFields = {
          serviceType,
          softwareOsInstall: Boolean(device.softwareOsInstall),
          softwareDriversUpdates: Boolean(device.softwareDriversUpdates),
          softwareDataBackupRestore: Boolean(device.softwareDataBackupRestore),
          softwareAccountSetup: Boolean(device.softwareAccountSetup),
          softwarePerformanceTune: Boolean(device.softwarePerformanceTune),
          softwareThirdPartyApps: Boolean(device.softwareThirdPartyApps),
          softwareRequestedNotes,
          softwareLicenseAttested: Boolean(device.softwareLicenseAttested),
          softwareInstallerSource: normalizedInstallerSource,
          softwareInstallerSourceNote,
        } as const;

        job = await prisma.job.create({
          data: {
            orgId,
            branchId,
            jobNumber,
            // The first stage of the business's trade; null for repair.
            stageKey: orgTrade.stages?.[0]?.key ?? null,
            ...(tradeIntake ? { intakeDetails: answersByDevice[i] } : {}),
            clientId: clientId,
            createdById: session.user.id,
            ...(deviceId ? { deviceId } : {}),
            deviceType: device.deviceType,
            brand: sanitizeText(device.brand),
            model: sanitizeText(device.model),
            serialOrImei: serial,
            accessories: sanitizeOptionalText(device.accessories),
            physicalNotes: sanitizeOptionalText(device.physicalNotes),
            issueDescription: sanitizeText(device.issueDescription),
            ...(serviceType !== "HARDWARE" ? { repairPath: "IN_HOUSE" } : {}),
            ...softwareFields,
            vatApplicable,
            receivedAt,
          },
          select: { id: true, jobNumber: true },
        });
        break;
      } catch (error) {
        // A job-number collision with a concurrent intake: take the next number.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          continue;
        }
        throw error;
      }
    }

      if (!job) {
        return { error: "Could not allocate unique job number. Please retry." };
      }

    createdJobs.push(job);
    // The client is back with this item: earlier service reminders for it are called off.
    if (tradeIntake && serials[i]) {
      await cancelServiceRemindersFor(orgId, clientId, serials[i], job.id).catch(() => 0);
    }
    Object.assign(keptOnClient, answersKeptOnClient(orgTrade.template, answersByDevice[i] ?? {}));

    await jobHistoryWrite(prisma, {
        orgId,
        jobId: job.id,
        userId: session.user.id,
        action: "JOB_CREATED",
        detail: JSON.stringify({ status: "RECEIVED" }),
      });
    }

    // Answers the next job can start from (a tailor's measurements, a
    // garage's vehicle), kept on the client. Best effort: the jobs stand.
    if (Object.keys(keptOnClient).length > 0 && clientId) {
      try {
        const current = await prisma.client.findFirst({ where: { id: clientId, orgId }, select: { tradeDetails: true } });
        const before = current?.tradeDetails && typeof current.tradeDetails === "object" ? (current.tradeDetails as Record<string, unknown>) : {};
        await prisma.client.updateMany({ where: { id: clientId, orgId }, data: { tradeDetails: { ...before, ...keptOnClient, [KEPT_ON]: new Date().toISOString().slice(0, 10) } } });
      } catch (error) {
        console.error("[createJobAction] keeping intake answers on the client failed", error);
      }
    }

    const parsedDevicesForNotify = parseDevices(parsed.data.devicesJson);
    const firstDevice = parsedDevicesForNotify.ok ? parsedDevicesForNotify.devices[0] : null;
    for (const j of createdJobs) {
      notifyJobCreated({
        orgId,
        jobId: j.id,
        jobNumber: j.jobNumber,
        clientName: parsed.data.fullName ?? "Client",
        deviceLabel: firstDevice ? shownDeviceName(firstDevice.brand, firstDevice.model) || "Device" : "Device",
        actorName: user.name ?? user.email ?? "Unknown",
      }).catch(() => {});
    }
    // One "job received" message to the client per visit, with the tracking
    // link (owner 2026-12-08), when the business sends WhatsApp updates.
    if (createdJobs.length) {
      await notifyClientJobCreated({
        orgId,
        jobId: createdJobs[0]!.id,
        jobNumber: createdJobs[0]!.jobNumber,
        alsoJobNumbers: createdJobs.slice(1).map((j) => j.jobNumber),
        phone: canonicalPhone,
        customerName: sanitizeText(parsed.data.fullName),
      }).catch((err) => console.error("[createJobAction] client message failed", err));
    }
    // The form sends the "before" photos next, through /api/upload: together
    // with the job they would pass the size a server action may be.
    return { error: null, created: createdJobs.map((j) => j.id) };
  } catch (err) {
    // Preserve Next redirect behavior
    const digest =
      err && typeof err === "object" && "digest" in err
        ? String((err as { digest?: unknown }).digest)
        : "";
    if (digest.includes("NEXT_REDIRECT")) throw err;

    const msg = err instanceof Error ? err.message : "Failed to create job";
    console.error("[createJobAction]", msg);
    return { error: msg };
  }
}
