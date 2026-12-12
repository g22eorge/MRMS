import { Resend } from "resend";

import { TRIAL_DAYS } from "@/lib/billing-access";
import { duukarSender } from "@/lib/notifications/sender";

// Duukar's own account emails. DUUKAR_EMAIL_FROM (hello@duukar.com, once
// verified with Resend) wins over the older EMAIL_FROM.
const FROM = duukarSender() ?? process.env.EMAIL_FROM ?? "Duukar <noreply@app.eagleinfosolutions.com>";

async function send(to: string, subject: string, html: string) {
  if (!process.env.RESEND_API_KEY) {
    console.warn("[email] RESEND_API_KEY not set — skipping email to", to);
    return;
  }
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    await resend.emails.send({ from: FROM, to, subject, html });
  } catch (err) {
    console.error("[email] send failed", err);
  }
}

// Shared styles
const base = (body: string) => `
  <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px 24px;background:#0d0d0d;color:#e5e5e5;border-radius:12px">
    <div style="margin-bottom:24px">
      <span style="font-size:11px;font-weight:700;letter-spacing:0.18em;text-transform:uppercase;color:#C9A227">Duukar</span>
    </div>
    ${body}
    <div style="margin-top:32px;border-top:1px solid #2a2a2a;padding-top:16px">
      <p style="font-size:11px;color:#555;margin:0">You're receiving this because you have an account on Duukar.</p>
    </div>
  </div>
`;

/**
 * Escape a value before it is interpolated into an email's HTML.
 *
 * `sanitizeText` only collapses whitespace despite its name — it strips no
 * markup at all. Org names and profile names are user-set, so interpolating
 * them raw let a workspace called `<script>…` or `"><img onerror=…>` inject
 * markup into the mail. Self-targeted (these go to the org's own admin), which
 * is why it is low severity rather than none.
 */
function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendWelcomeEmail(to: string, name: string, orgName: string) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  await send(to, `Welcome to Duukar — ${esc(orgName)}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#fff;margin:0 0 8px">Welcome, ${esc(name)}!</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">Your workspace <strong style="color:#fff">${esc(orgName)}</strong> is live. You're on a free ${TRIAL_DAYS}-day trial — no credit card needed.</p>
    <a href="${appUrl}/dashboard" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none">Open your workspace →</a>
  `));
}

export async function sendTrialExpiryWarning(to: string, name: string, orgName: string, daysLeft: number) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  await send(to, `Your trial ends in ${daysLeft} day${daysLeft !== 1 ? "s" : ""} — ${esc(orgName)}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#fff;margin:0 0 8px">Trial ending soon</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">Your free trial for <strong style="color:#fff">${esc(orgName)}</strong> ends in <strong style="color:#C9A227">${daysLeft} day${daysLeft !== 1 ? "s" : ""}</strong>. Upgrade to keep your data and continue managing repairs.</p>
    <a href="${appUrl}/settings/billing" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none">Upgrade now →</a>
  `));
}

export async function sendPaymentConfirmation(to: string, name: string, orgName: string, plan: string, amount: number) {
  await send(to, `Payment confirmed — ${esc(orgName)}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#fff;margin:0 0 8px">Payment confirmed ✓</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">Thank you, ${esc(name)}. Your <strong style="color:#fff">${esc(plan)}</strong> subscription for <strong style="color:#fff">${esc(orgName)}</strong> is active.</p>
    <div style="background:#1a1a1a;border-radius:8px;padding:16px;margin-bottom:24px">
      <p style="margin:0;font-size:13px;color:#aaa">Amount charged</p>
      <p style="margin:4px 0 0;font-size:24px;font-weight:700;color:#C9A227">UGX ${amount.toLocaleString()}</p>
    </div>
    <p style="color:#555;font-size:12px;margin:0">You will be billed monthly. Cancel anytime from Settings → Billing.</p>
  `));
}

export async function sendPaymentFailedAlert(to: string, name: string, orgName: string) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  await send(to, `Action required: payment failed — ${esc(orgName)}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#e55;margin:0 0 8px">Payment failed</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">We couldn't process your payment for <strong style="color:#fff">${esc(orgName)}</strong>. Please update your payment method to avoid losing access.</p>
    <a href="${appUrl}/settings/billing" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none">Update payment →</a>
  `));
}

/**
 * The link from "Forgot password?". Says nothing about whether the request
 * was expected: someone who did not ask for it should be able to ignore it.
 */
export async function sendPasswordResetEmail(to: string, name: string, url: string) {
  await send(
    to,
    "Reset your Duukar password",
    base(`
      <h2 style="font-size:18px;margin:0 0 12px">Reset your password</h2>
      <p style="font-size:14px;line-height:1.6;margin:0 0 20px">Hi ${esc(name)}, use the button below to choose a new password. The link works once, for one hour.</p>
      <p style="margin:0 0 20px"><a href="${esc(url)}" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 22px;border-radius:10px;text-decoration:none">Choose a new password</a></p>
      <p style="font-size:12px;color:#888;margin:0">If you did not ask for this, ignore this email and your password stays as it is.</p>
    `),
  );
}
