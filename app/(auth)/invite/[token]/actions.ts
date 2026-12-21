"use server";

import { redirect } from "next/navigation";
import { LEAKED_PASSWORD_MESSAGE, passwordIsLeaked } from "@/lib/auth/leaked-password";
import { z } from "zod";

import { redeemInvite } from "@/lib/invite-redeem";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";

const acceptSchema = z.object({
  token: z.string().min(1),
  name: z.string().min(2, "Name must be at least 2 characters").max(80),
  password: z.string().min(8, "Password must be at least 8 characters"),
  confirm: z.string().min(1),
}).refine((d) => d.password === d.confirm, {
  message: "Passwords do not match",
  path: ["confirm"],
});

export type AcceptInviteState = {
  error?: string;
  fieldErrors?: Record<string, string[]>;
};

export async function acceptInvite(
  _prev: AcceptInviteState,
  formData: FormData,
): Promise<AcceptInviteState> {
  const raw = {
    token: formData.get("token") as string,
    name: (formData.get("name") as string)?.trim(),
    password: formData.get("password") as string,
    confirm: formData.get("confirm") as string,
  };

  const parsed = acceptSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const { token, name, password } = parsed.data;
  if (await passwordIsLeaked(password)) return { error: LEAKED_PASSWORD_MESSAGE };

  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null);
  const result = await redeemInvite({ token, name, password, signedInUserId: session?.user?.id ?? null });

  switch (result.status) {
    case "INVALID":
      return { error: "Invite link is invalid." };
    case "USED":
      return { error: "This invite has already been used." };
    case "EXPIRED":
      return { error: "This invite has expired. Ask your admin to send a new one." };
    case "OTHER_WORKSPACE":
      return { error: "This email already belongs to a different workspace." };
    case "SIGN_IN_FIRST":
      return { error: "This email already has an account. Sign in with it first, then open this invite link again." };
    case "NO_SEAT":
      return { error: `${result.reason} Ask your admin to free a seat or upgrade the plan.` };
    case "REDEEMED":
      break;
  }

  // A new account signs in with the password just chosen. An existing one is
  // already signed in: that is how it was allowed to accept.
  if (result.createdAccount) {
    await auth.api.signInEmail({
      body: { email: result.email, password, callbackURL: "/dashboard" },
      headers: await headers(),
    });
  }

  redirect("/dashboard");
}
