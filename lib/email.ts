import { Resend } from "resend";

import { formatMoney } from "@/lib/currency";
import { planLabel } from "@/lib/plan-labels";
import { plural } from "@/lib/plural";
import { recordErrorEvent, withoutAddresses } from "@/lib/error-events";
import { TRIAL_DAYS } from "@/lib/billing-access";
import { duukarSender } from "@/lib/notifications/sender";
import { withShortAddresses } from "@/lib/notifications/message-html";
import { oneLineSubject } from "@/lib/notifications/subject";
import { DUUKAR_CONTACT_EMAIL, duukarHelpWhatsApp } from "@/lib/duukar-contact";

// Duukar's own account emails. DUUKAR_EMAIL_FROM (hello@duukar.com, once
// verified with Resend) wins over the older EMAIL_FROM.
const FROM = duukarSender() ?? process.env.EMAIL_FROM ?? "Duukar <noreply@app.eagleinfosolutions.com>";

/**
 * Puts a failed account email on the console's Errors page: "Forgot password?"
 * tells the person it was sent either way. Only the reason, never who to.
 */
async function recordNotSent(reason: string) {
  await recordErrorEvent(new Error(`Duukar's own email was not sent: ${withoutAddresses(reason)}`), { kind: "email" });
}

/** True when the mail service took it. */
async function send(to: string, subject: string, html: string): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) {
    console.warn("[email] RESEND_API_KEY not set — skipping email to", to);
    // Expected on a developer's machine; on the live site it is a fault.
    if (process.env.NODE_ENV === "production") await recordNotSent("no Resend key is set");
    return false;
  }
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    // It reports a refusal in the result, not by throwing.
    const { error } = await resend.emails.send({ from: FROM, to, subject: oneLineSubject(subject), html });
    if (error) {
      console.error("[email] send refused", error.message);
      await recordNotSent(error.message);
    }
    return !error;
  } catch (err) {
    console.error("[email] send failed", err);
    await recordNotSent(err instanceof Error ? err.message : "the mail service did not answer");
    return false;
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

export type WelcomeEmail = {
  to: string;
  name: string;
  orgName: string;
  /** Whether the business has Reports, which is where Ask Duukar answers from. */
  canAsk: boolean;
  onFreePlan: boolean;
  /** Where this business signs in: the commercial site (lib/org-links). */
  origin: string;
  /** The first record the business makes: a job when it has repairs, else a sale. */
  firstRecord: "job" | "sale";
  /** The business's own repair request form and its counter poster, or null. */
  requestForm: { url: string; posterUrl: string } | null;
};

const button = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none">${label}</a>`;
const link = (href: string, label: string) => `<a href="${esc(href)}" style="color:#C9A227;font-weight:700">${label}</a>`;

export async function sendWelcomeEmail(w: WelcomeEmail) {
  const origin = w.origin.replace(/\/$/, "");
  await send(w.to, `Welcome to Duukar — ${esc(w.orgName)}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#fff;margin:0 0 8px">Welcome, ${esc(w.name)}!</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">Your workspace <strong style="color:#fff">${esc(w.orgName)}</strong> is live. ${w.onFreePlan ? "You're on the free plan, which has no end date." : `You're on a free ${TRIAL_DAYS}-day trial — no credit card needed.`}</p>
    ${w.canAsk ? `<p style="color:#aaa;line-height:1.6;margin:0 0 24px">Once you have recorded a few sales or jobs, ask Duukar a question in plain words, like "How much have I collected today?", and it answers from your own records.</p>` : ""}
    ${button(`${origin}/dashboard`, "Open your workspace →")}
    <p style="color:#aaa;line-height:1.6;margin:16px 0 0;font-size:13px">Sign in any time at ${link(`${origin}/login`, esc(`${origin.replace(/^https?:\/\//, "")}/login`))}</p>
    ${welcomeFirstSteps(origin, w.firstRecord)}
    ${w.requestForm ? welcomeRequestForm(w.requestForm) : ""}
    ${welcomeHelp()}
  `));
}

/** Three things to do first, each a link to the page that does it. */
export function welcomeFirstSteps(origin: string, firstRecord: "job" | "sale"): string {
  const steps = [
    link(`${origin}/settings/branding`, "Add your logo"),
    link(`${origin}/settings/users`, "Add a staff member"),
    firstRecord === "job" ? link(`${origin}/jobs/new`, "Book in your first job") : link(`${origin}/pos/till`, "Record your first sale"),
  ];
  return `
    <div style="margin-top:28px;border-top:1px solid #2a2a2a;padding-top:20px">
      <h3 style="font-size:15px;font-weight:700;color:#fff;margin:0 0 8px">Three first steps</h3>
      <ol style="color:#aaa;line-height:1.8;margin:0;padding-left:20px">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>
    </div>`;
}

/** The welcome email's part about the business's own repair request form and its counter poster. */
export function welcomeRequestForm(form: { url: string; posterUrl: string }): string {
  return `
    <div style="margin-top:28px;border-top:1px solid #2a2a2a;padding-top:20px">
      <h3 style="font-size:15px;font-weight:700;color:#fff;margin:0 0 8px">Your repair request form</h3>
      <p style="color:#aaa;line-height:1.6;margin:0 0 12px">Share your ${link(form.url, "repair request form")} with your clients: copy its link from Intake. What they send lands there, and you get an email for each one.</p>
      <p style="color:#aaa;line-height:1.6;margin:0">Print the ${link(form.posterUrl, "counter poster")} with its QR code, so walk-in clients can scan it.</p>
    </div>`;
}

/** Where a new business asks for help: Duukar's WhatsApp, and its email. */
export function welcomeHelp(env: Record<string, string | undefined> = process.env): string {
  const whatsApp = duukarHelpWhatsApp(env);
  const email = link(`mailto:${DUUKAR_CONTACT_EMAIL}`, DUUKAR_CONTACT_EMAIL);
  const how = whatsApp ? `WhatsApp us on ${link(`https://wa.me/${whatsApp}`, `+${whatsApp}`)} or email ${email}` : `email ${email}`;
  return `<p style="color:#aaa;line-height:1.6;margin:28px 0 0">Need a hand? ${how}.</p>`;
}

export async function sendTrialExpiryWarning(to: string, name: string, orgName: string, daysLeft: number) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  await send(to, `Your trial ends in ${daysLeft} day${daysLeft !== 1 ? "s" : ""} — ${esc(orgName)}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#fff;margin:0 0 8px">Trial ending soon</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">Your free trial for <strong style="color:#fff">${esc(orgName)}</strong> ends in <strong style="color:#C9A227">${daysLeft} day${daysLeft !== 1 ? "s" : ""}</strong>. After that, pay for a plan or carry on with the free one. Your records stay either way.</p>
    <a href="${appUrl}/settings/billing" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none">Choose a plan →</a>
  `));
}

/** `renewsOn` is the renewal date in words, "28 Dec 2026". */
export async function sendRenewalReminder(to: string, orgName: string, plan: string, renewsOn: string, daysLeft: number) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const when = daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
  await send(to, `Your plan renews ${when}: ${orgName}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#fff;margin:0 0 8px">Your plan renews ${when}</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">The <strong style="color:#fff">${esc(planLabel(plan))}</strong> plan for <strong style="color:#fff">${esc(orgName)}</strong> is paid until <strong style="color:#C9A227">${esc(renewsOn)}</strong>. Nothing is charged automatically, so pay before then to keep it. Paying early adds to the time you have left.</p>
    <a href="${appUrl}/settings/billing" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none">Pay for the plan →</a>
  `));
}

export async function sendPaymentConfirmation(to: string, name: string, orgName: string, plan: string, amount: number, currency?: string | null) {
  await send(to, `Payment confirmed — ${esc(orgName)}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#fff;margin:0 0 8px">Payment confirmed ✓</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">Thank you, ${esc(name)}. Your <strong style="color:#fff">${esc(planLabel(plan))}</strong> subscription for <strong style="color:#fff">${esc(orgName)}</strong> is active.</p>
    <div style="background:#1a1a1a;border-radius:8px;padding:16px;margin-bottom:24px">
      <p style="margin:0;font-size:13px;color:#aaa">Amount charged</p>
      <p style="margin:4px 0 0;font-size:24px;font-weight:700;color:#C9A227">${esc(formatMoney(amount, currency || "UGX"))}</p>
    </div>
    <p style="color:#555;font-size:12px;margin:0">Nothing is charged automatically. Pay again in Settings → Billing before your paid time ends.</p>
  `));
}

export async function sendPaymentFailedAlert(to: string, name: string, orgName: string) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  await send(to, `Payment not received — ${esc(orgName)}`, base(`
    <h2 style="font-size:20px;font-weight:700;color:#e55;margin:0 0 8px">Payment not received</h2>
    <p style="color:#aaa;line-height:1.6;margin:0 0 24px">We have not received a payment for <strong style="color:#fff">${esc(orgName)}</strong>. You can pay again or choose another plan, including the free one. Your records stay either way.</p>
    <a href="${appUrl}/settings/billing" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none">Open billing →</a>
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

/** The code that proves a new sign-up owns its email, before a workspace opens. True when sent. */
export async function sendSignUpCodeEmail(to: string, name: string, code: string, minutes: number): Promise<boolean> {
  return send(
    to,
    `${code} is your Duukar code`,
    base(`
      <h2 style="font-size:18px;margin:0 0 12px">Confirm your email</h2>
      <p style="font-size:14px;line-height:1.6;margin:0 0 20px">Hi ${esc(name)}, type this code on the Duukar page to open your workspace. It works for ${minutes} minutes.</p>
      <p style="font-size:28px;font-weight:700;letter-spacing:0.3em;margin:0 0 20px;color:#C9A227">${esc(code)}</p>
      <p style="font-size:12px;color:#888;margin:0">If you did not sign up for Duukar, ignore this email. Nothing opens without the code.</p>
    `),
  );
}

/** An alert for the owner (lib/ops-alerts.ts). Each line is one plain sentence or label. */
export async function sendOpsAlert(to: string, subject: string, lines: string[]): Promise<boolean> {
  return send(
    to,
    subject,
    base(`
      <h2 style="font-size:18px;margin:0 0 12px">${esc(subject)}</h2>
      ${lines.map((line) => `<p style="font-size:14px;line-height:1.6;margin:0 0 10px">${esc(withShortAddresses(line))}</p>`).join("")}
    `),
  );
}

/** A page crashed in somebody's browser. `message` comes from that browser. */
export async function sendCrashAlert(to: string, page: string, message: string): Promise<boolean> {
  return send(to, `A page crashed: ${page}`, base(`
    <h2 style="font-size:18px;font-weight:700;color:#fff;margin:0 0 12px">A page crashed in someone's browser</h2>
    <p style="font-size:14px;line-height:1.6;margin:0 0 8px">Page: <strong>${esc(page)}</strong></p>
    <p style="font-size:14px;line-height:1.6;margin:0 0 20px">Error: ${esc(message)}</p>
    <p style="font-size:12px;color:#999;margin:0">The details are in the platform console, under Errors. The same crash is emailed at most once a day.</p>
  `));
}

export type MorningSummaryEmail = {
  to: string;
  name: string;
  orgName: string;
  /** "Friday 11 Dec": the day the figures are for. */
  day: string;
  collected: string;
  spent: string;
  owed: string;
  findings: Array<{ text: string; todo: string }>;
  /** Mondays only: clients who came for the first time last week, and who passed 3 months without coming in. */
  clients?: { newThisWeek: number; quietThisWeek: number };
  /** Where this business signs in: Duukar, or Eagle Info's own site. */
  origin: string;
};

/** Subject and body, apart from the sending so both can be tested. */
export function morningSummaryContent(m: MorningSummaryEmail): { subject: string; html: string } {
  const figure = (label: string, value: string) =>
    `<td style="padding:12px 8px;background:#1a1a1a"><p style="margin:0;font-size:12px;color:#aaa">${esc(label)}</p><p style="margin:4px 0 0;font-size:16px;font-weight:700;color:#fff">${esc(value)}</p></td>`;
  const list = m.findings.length
    ? `<p style="font-size:14px;font-weight:700;color:#fff;margin:24px 0 8px">What to chase today</p>
       <ol style="margin:0;padding-left:20px;color:#e5e5e5;font-size:14px;line-height:1.6">${m.findings
         .map((f) => `<li style="margin-bottom:10px">${esc(f.text)} <span style="color:#aaa">${esc(f.todo)}</span></li>`)
         .join("")}</ol>`
    : `<p style="font-size:14px;color:#aaa;margin:24px 0 0">Nothing urgent in your figures today.</p>`;
  const clients = m.clients
    ? `<p style="font-size:14px;font-weight:700;color:#fff;margin:24px 0 8px">Your clients last week</p>
       <p style="font-size:14px;line-height:1.6;color:#e5e5e5;margin:0">${plural(m.clients.newThisWeek, "new client")}. ${plural(m.clients.quietThisWeek, "client")} went quiet, not in for 3 months. ${link(`${m.origin}/clients/activity`, "See who to call")}</p>`
    : "";
  return {
    // A subject is plain text: escaping it would show "&amp;" to the reader.
    subject: `${m.orgName.replace(/\s+/g, " ").trim()}: ${m.collected} collected ${m.day}`,
    html: base(`
      <h2 style="font-size:20px;font-weight:700;color:#fff;margin:0 0 4px">Good morning, ${esc(m.name)}</h2>
      <p style="font-size:14px;color:#aaa;margin:0 0 16px">${esc(m.orgName)}, ${esc(m.day)}</p>
      <table role="presentation" width="100%" cellspacing="4" cellpadding="0"><tr>${figure("Collected", m.collected)}${figure("Spent", m.spent)}${figure("Owed to you now", m.owed)}</tr></table>
      ${list}
      ${clients}
      <p style="margin:24px 0 0"><a href="${esc(m.origin)}/ai-insights" style="display:inline-block;background:#C9A227;color:#000;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;text-decoration:none">Ask Duukar about it</a></p>
      <p style="font-size:12px;color:#999;margin:24px 0 0">You get this each morning as an administrator. <a href="${esc(m.origin)}/settings/notifications" style="color:#C9A227">Turn it off in Notifications</a>.</p>
    `),
  };
}

export async function sendMorningSummary(m: MorningSummaryEmail): Promise<boolean> {
  const { subject, html } = morningSummaryContent(m);
  return send(m.to, subject, html);
}
