"use server";

import { AnnouncementLevel } from "@prisma/client";
import { revalidatePath, revalidateTag } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { ANNOUNCEMENTS_TAG } from "@/lib/announcements";
import { flash, flashError } from "@/lib/flash";
import { PLATFORM_ROUTES } from "@/lib/platform/routes";

const LEVELS = Object.values(AnnouncementLevel);

export async function createAnnouncementAction(formData: FormData) {
  const admin = await requirePlatformAdmin();

  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const levelRaw = String(formData.get("level") ?? "INFO").trim().toUpperCase();
  const level = LEVELS.find((l) => l === levelRaw) ?? AnnouncementLevel.INFO;
  const startsAtRaw = String(formData.get("startsAt") ?? "").trim();
  const endsAtRaw = String(formData.get("endsAt") ?? "").trim();
  if (!title || !body) {
    redirect(flashError(PLATFORM_ROUTES.announcements, "An announcement needs a title and a message."));
  }

  const created = await prisma.systemAnnouncement.create({
    data: {
      title,
      body,
      level,
      startsAt: startsAtRaw ? new Date(startsAtRaw) : null,
      endsAt: endsAtRaw ? new Date(endsAtRaw) : null,
      createdById: admin.id,
    },
    select: { id: true },
  });

  await writeSystemAuditEvent({
    actorUserId: admin.id,
    entityType: "SystemAnnouncement",
    entityId: created.id,
    action: "ANNOUNCEMENT_PUBLISHED",
    summary: `${level}: ${title}`,
  });

  revalidateTag(ANNOUNCEMENTS_TAG, "max");
  revalidatePath(PLATFORM_ROUTES.announcements);
  redirect(flash(PLATFORM_ROUTES.announcements, "Announcement published"));
}

export async function toggleAnnouncementAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const id = String(formData.get("id") ?? "").trim();
  const isActive = String(formData.get("isActive") ?? "") === "true";
  if (!id) return;
  await prisma.systemAnnouncement.update({ where: { id }, data: { isActive: !isActive } });
  await writeSystemAuditEvent({
    actorUserId: admin.id,
    entityType: "SystemAnnouncement",
    entityId: id,
    action: isActive ? "ANNOUNCEMENT_HIDDEN" : "ANNOUNCEMENT_SHOWN",
    summary: `Announcement ${isActive ? "hidden" : "shown"}`,
  });
  revalidateTag(ANNOUNCEMENTS_TAG, "max");
  revalidatePath(PLATFORM_ROUTES.announcements);
  redirect(flash(PLATFORM_ROUTES.announcements, isActive ? "Announcement hidden" : "Announcement shown"));
}

export async function deleteAnnouncementAction(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;
  await prisma.systemAnnouncement.delete({ where: { id } });
  await writeSystemAuditEvent({
    actorUserId: admin.id,
    entityType: "SystemAnnouncement",
    entityId: id,
    action: "ANNOUNCEMENT_DELETED",
    summary: `Announcement ${id} deleted`,
  });
  revalidateTag(ANNOUNCEMENTS_TAG, "max");
  revalidatePath(PLATFORM_ROUTES.announcements);
  redirect(flash(PLATFORM_ROUTES.announcements, "Announcement deleted"));
}
