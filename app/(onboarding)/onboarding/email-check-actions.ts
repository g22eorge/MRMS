"use server";

import { redirect } from "next/navigation";

import { confirmSignUpCode, sendSignUpCode } from "@/lib/auth/sign-up-email-check";
import { getCurrentUserRole } from "@/lib/session";

export type EmailCheckState = { error?: string; notice?: string };

const REFUSALS: Record<string, string> = {
  wrong: "That code is not right. Check the email and try again.",
  expired: "That code has run out. Send a new one.",
  too_many: "Too many wrong tries. Send a new code.",
  none: "There is no code waiting. Send a new one.",
  slow_down: "Too many tries in a minute. Wait a moment, then try again.",
};

export async function confirmEmailCode(_prev: EmailCheckState, formData: FormData): Promise<EmailCheckState> {
  const { user } = await getCurrentUserRole();
  if (user.orgId) redirect("/dashboard");
  const result = await confirmSignUpCode(user.id, String(formData.get("code") ?? ""));
  if (result === "ok") redirect("/onboarding");
  return { error: REFUSALS[result] ?? REFUSALS.wrong };
}

export async function sendEmailCodeAgain(_prev: EmailCheckState): Promise<EmailCheckState> {
  const { user } = await getCurrentUserRole();
  if (user.orgId) redirect("/dashboard");
  const result = await sendSignUpCode({ id: user.id, email: user.email, name: user.name });
  if (result.sent) return { notice: "A new code is on its way." };
  return {
    error: result.reason === "wait"
      ? "A code was sent a moment ago. Wait a minute, then try again."
      : "The email did not go out. Try again in a minute.",
  };
}
