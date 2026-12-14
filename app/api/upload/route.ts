import { unlink } from "fs/promises";
import path from "path";

import { NextRequest, NextResponse } from "next/server";

import { prisma } from "@/lib/prisma";
import { can } from "@/lib/permissions";
import { branchWhere } from "@/lib/branches/scope";
import { rateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { sanitizeText } from "@/lib/sanitize";
import { getUploadsRoot } from "@/lib/storage";
import { UPLOAD_TOO_LARGE_MESSAGE } from "@/lib/upload-limits";
import { uploadJobImage, deleteBlobObject } from "@/lib/blob-storage";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { apiModuleDenied } from "@/lib/module-access";
import { jobHistoryWrite } from "@/lib/audit/record";

const ALLOWED_LABELS = new Set(["before", "during", "after", "other"]);

export async function POST(req: NextRequest) {
  const { session, user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  try {
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace is read-only.";
    return NextResponse.json({ error: message }, { status: 403 });
  }

  // Per-user upload rate limit (lib/rate-limit.ts).
  const rl = await rateLimit.upload(user.id);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many uploads. Please wait a moment." },
      { status: 429, headers: rateLimitHeaders(rl.retryAfterMs) },
    );
  }

  // A request larger than the server accepts arrives cut short and cannot be
  // read as a form. Say so, instead of failing with no message.
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: UPLOAD_TOO_LARGE_MESSAGE }, { status: 413 });
  }
  const jobId = String(formData.get("jobId") ?? "");
  const rawLabel = sanitizeText(String(formData.get("label") ?? "other")).toLowerCase();
  const label = ALLOWED_LABELS.has(rawLabel) ? rawLabel : "other";
  const files = formData.getAll("files") as File[];

  if (!jobId || files.length === 0) {
    return NextResponse.json({ error: "Invalid upload payload" }, { status: 400 });
  }

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId, ...branchWhere(user) },
    select: { id: true, assignedToId: true, createdById: true },
  });
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const roleAllowed = [
    "ADMIN",
    "OPS",
    "TECHNICIAN_INTERNAL",
    "TECHNICIAN_EXTERNAL",
  ].includes(user.role);
  // Whoever books a device in adds its "before" photos there and then, whatever
  // their role: the intake form sends them here once the job exists.
  const bookingItIn =
    label === "before"
    && can.createJob(user)
    && job.createdById === session.user.id
    && (await prisma.auditLog.count({
      where: { orgId, jobId, action: "JOB_CREATED", createdAt: { gte: new Date(Date.now() - 60 * 60_000) } },
    })) > 0;
  if (!roleAllowed && !bookingItIn) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (
    (user.role === "TECHNICIAN_INTERNAL" || user.role === "TECHNICIAN_EXTERNAL") &&
    job.assignedToId !== session.user.id &&
    !bookingItIn
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Client portal: job photos default to "CLIENT" (shown to the customer);
  // ADMIN/OPS untick "Visible to client" to keep one staff-only, which sends an
  // explicit "INTERNAL". Validation + storage handled by the Blob helper.
  const visibility = String(formData.get("visibility") ?? "CLIENT").toUpperCase() === "INTERNAL" ? "INTERNAL" : "CLIENT";

  const created = [];
  for (const file of files) {
    const up = await uploadJobImage(jobId, file);
    if (!up.ok) {
      return NextResponse.json({ error: up.error }, { status: 400 });
    }
    const photo = await prisma.photo.create({
      data: {
        jobId,
        orgId,
        url: up.image.url,
        label,
        visibility,
        storageKey: up.image.key,
        mimeType: up.image.mimeType,
        uploadedById: session.user.id,
      },
    });
    await jobHistoryWrite(prisma, {
        orgId,
        jobId,
        userId: session.user.id,
        action: "PHOTO_UPLOADED",
        detail: JSON.stringify({ photoId: photo.id, label, visibility }),
      }).catch((err) => console.error("[upload] audit log (PHOTO_UPLOADED) failed:", err));
    created.push(photo);
  }

  return NextResponse.json(created);
}

/** Toggle whether a photo is visible to the client portal. ADMIN/OPS only. */
export async function PATCH(req: NextRequest) {
  const { session, user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  if (!["ADMIN", "OPS"].includes(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Workspace is read-only." }, { status: 403 });
  }

  const id = req.nextUrl.searchParams.get("id");
  const visibility = req.nextUrl.searchParams.get("visibility") === "CLIENT" ? "CLIENT" : "INTERNAL";
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const photo = await prisma.photo.findUnique({ where: { id }, select: { id: true, jobId: true } });
  if (!photo) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // Tenant isolation: the photo's job must be in this org.
  const job = await prisma.job.findFirst({ where: { id: photo.jobId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!job) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.photo.update({ where: { id }, data: { visibility } });
  await jobHistoryWrite(prisma, { orgId, jobId: photo.jobId, userId: session.user.id, action: "PHOTO_VISIBILITY_CHANGED", detail: JSON.stringify({ photoId: id, visibility }) }).catch(() => {});

  return NextResponse.json({ success: true, visibility });
}

export async function DELETE(req: NextRequest) {
  const { session, user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  if (user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace is read-only.";
    return NextResponse.json({ error: message }, { status: 403 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const photo = await prisma.photo.findUnique({ where: { id } });
  if (!photo) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Tenant isolation: ensure the photo belongs to a job in this org.
  const job = await prisma.job.findFirst({ where: { id: photo.jobId, orgId, ...branchWhere(user) }, select: { id: true } });
  if (!job) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const isLegacyDisk = photo.url.startsWith("/api/uploads/");
  await prisma.photo.deleteMany({ where: { id, job: { orgId } } });
  await jobHistoryWrite(prisma, {
      orgId,
      jobId: photo.jobId,
      userId: session.user.id,
      action: "PHOTO_DELETED",
      detail: JSON.stringify({ photoId: id }),
    }).catch((err) => console.error("[upload] audit log (PHOTO_DELETED) failed:", err));

  // Remove the stored object: legacy disk file, or the Blob object.
  if (isLegacyDisk) {
    const uploadsRoot = getUploadsRoot();
    const absPath = path.resolve(uploadsRoot, photo.url.slice("/api/uploads/".length));
    if (absPath.startsWith(path.resolve(uploadsRoot) + path.sep)) {
      try { await unlink(absPath); } catch { /* ignore missing file */ }
    }
  } else {
    await deleteBlobObject(photo.storageKey || photo.url);
  }

  return NextResponse.json({ success: true });
}
