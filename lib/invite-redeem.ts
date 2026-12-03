import { hashPassword } from "better-auth/crypto";

import { claimSeat } from "@/lib/plan-limits";
import { isPlatformAdminEmail } from "@/lib/platform-admin";
import { prisma } from "@/lib/prisma";

/**
 * Redeeming an invite: the one place a link turns into a member of an
 * organisation.
 *
 * - The invite is claimed inside the transaction (`usedAt` still null), so a
 *   link opened twice makes one member.
 * - A seat is taken under the organisation lock, like every other way of
 *   making a user active.
 * - An address that already has an account is attached only for the person
 *   signed in as that account. Sign-up checks no email, so anyone can register
 *   an address they do not own and wait for it to be invited; attaching that
 *   account on the strength of the link alone would hand them the role.
 */
export type RedeemInviteResult =
  | { status: "REDEEMED"; email: string; createdAccount: boolean }
  | { status: "INVALID" }
  | { status: "USED" }
  | { status: "EXPIRED" }
  | { status: "OTHER_WORKSPACE" }
  | { status: "SIGN_IN_FIRST"; email: string }
  | { status: "NO_SEAT"; reason: string };

export async function redeemInvite(input: {
  token: string;
  name: string;
  password: string;
  /** The account the browser is signed in as, if any. */
  signedInUserId?: string | null;
  now?: Date;
}): Promise<RedeemInviteResult> {
  const now = input.now ?? new Date();
  const hashed = await hashPassword(input.password);

  return prisma.$transaction(async (tx) => {
    // The invite row is locked first, so a link opened twice at once is
    // handled one after the other and the second sees it used.
    await tx.$queryRaw`SELECT 1 FROM "UserInvite" WHERE "token" = ${input.token} FOR UPDATE`;
    const invite = await tx.userInvite.findUnique({ where: { token: input.token } });
    if (!invite) return { status: "INVALID" } as const;
    if (invite.usedAt) return { status: "USED" } as const;
    if (invite.expiresAt < now) return { status: "EXPIRED" } as const;
    // An invite written before the address was reserved must not create it now.
    if (isPlatformAdminEmail(invite.email)) return { status: "INVALID" } as const;

    const existing = await tx.user.findUnique({
      where: { email: invite.email },
      select: { id: true, orgId: true },
    });
    if (existing?.orgId && existing.orgId !== invite.orgId) return { status: "OTHER_WORKSPACE" } as const;
    if (existing && existing.id !== input.signedInUserId) {
      return { status: "SIGN_IN_FIRST", email: invite.email } as const;
    }

    const seat = await claimSeat(tx, invite.orgId);
    if (!seat.allowed) return { status: "NO_SEAT", reason: seat.reason } as const;

    const claimed = await tx.userInvite.updateMany({
      where: { token: input.token, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count === 0) return { status: "USED" } as const;

    if (existing) {
      await tx.user.update({ where: { id: existing.id }, data: { orgId: invite.orgId, role: invite.role } });
      return { status: "REDEEMED", email: invite.email, createdAccount: false } as const;
    }

    const user = await tx.user.create({
      data: {
        name: input.name,
        email: invite.email,
        role: invite.role,
        orgId: invite.orgId,
        emailVerified: true, // the admin chose this address
      },
    });
    await tx.account.create({
      data: { accountId: user.id, providerId: "credential", userId: user.id, password: hashed },
    });
    return { status: "REDEEMED", email: invite.email, createdAccount: true } as const;
  });
}
