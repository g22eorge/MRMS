import { NextRequest, NextResponse } from "next/server";
import { requireOrgSession } from "@/lib/org-context";
import { getUnreadNotifications, getAllNotifications, getUnreadCount } from "@/lib/notifications";
import { getOrgModules } from "@/lib/module-access";
import { notificationHref } from "@/lib/notifications/link";
import { can } from "@/lib/permissions";

export async function GET(request: NextRequest) {
  const { user, orgId } = await requireOrgSession();

  if (!can.viewNotifications(user)) {
    return NextResponse.json({ notifications: [], unreadCount: 0 });
  }

  const searchParams = request.nextUrl.searchParams;
  const all = searchParams.get("all") === "true";
  const limit = Math.min(Math.max(parseInt(searchParams.get("limit") || "20", 10) || 20, 1), 100);

  try {
    const includeClient = can.viewClientInfo(user);
    const hideCosts = !can.viewCosts(user);
    const notifications = all
      ? await getAllNotifications(user.id, limit, { includeClient, hideCosts })
      : await getUnreadNotifications(user.id, limit, { includeClient, hideCosts });
    const unreadCount = await getUnreadCount(user.id, { hideCosts });
    const modules = await getOrgModules(orgId);

    return NextResponse.json({
      notifications: notifications.map((n) => ({
        ...n,
        href: notificationHref(n, user, modules),
        createdAt: n.createdAt.toISOString(),
        readAt: n.readAt?.toISOString() ?? null,
      })),
      unreadCount,
    });
  } catch (error) {
    console.error("Failed to fetch notifications", error);
    return NextResponse.json(
      { error: "Failed to fetch notifications" },
      { status: 500 }
    );
  }
}
