/**
 * Runs the application's scheduled jobs.
 *
 * On Vercel these were declared in vercel.json and invoked by Vercel Cron. Under
 * Docker nothing invokes them, so without this process the WhatsApp retry queue
 * stops draining, subscriptions stop advancing and data healing stops running
 * — silently, because nothing errors.
 *
 * The schedules are kept here, in one place, in the same cron syntax the
 * platform used. Each job is an authenticated HTTP call to its route, so the
 * work still happens inside the app with its own logging and tenant scoping;
 * this process only decides when.
 *
 *   APP_URL=http://app:3000 CRON_SECRET=... node scripts/scheduler.mjs
 */

const APP_URL = (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://app:3000").replace(/\/$/, "");
const CRON_SECRET = process.env.CRON_SECRET;

/** Same set, same schedules, as the retired vercel.json. */
const JOBS = [
  // Every 5 minutes: delivers messages that are due ("send later" pickup
  // reminders) and retries failed ones. Once a day left a 24-hour reminder up
  // to a day late and a failed status update eight days in the retrying.
  { name: "whatsapp-retry",         path: "/api/cron/whatsapp-retry",         schedule: "*/5 * * * *" },
  { name: "subscription-lifecycle", path: "/api/cron/subscription-lifecycle", schedule: "0 6 * * *" },
  { name: "data-heal",              path: "/api/cron/data-heal",              schedule: "30 2 * * *" },
  { name: "error-log-prune",        path: "/api/cron/error-log-prune",        schedule: "0 3 * * 0" },
  // Photos on repair requests that never became a job go after 30 days.
  { name: "request-photos",         path: "/api/cron/request-photos",         schedule: "45 2 * * *" },
  { name: "payment-reminders",      path: "/api/cron/payment-reminders",      schedule: "0 8 * * *" },
  // 07:00 UTC, 10:00 Kampala: how is it working, a week after a repair or
  // sale, and a check-up offer at six months. Off until a business turns it on.
  { name: "follow-ups",             path: "/api/cron/follow-ups",             schedule: "0 7 * * *" },
  { name: "fx-rates",               path: "/api/cron/fx-rates",               schedule: "0 5 * * *" },
  // Arrived from main, where vercel.json still scheduled it. That file is gone
  // here, so the route came across with nothing to invoke it — recurring
  // expenses would never have been raised and no payables digest sent.
  { name: "payables",               path: "/api/cron/payables",               schedule: "0 6 * * *" },
  // Campaigns with a schedule date are sent when it arrives.
  { name: "campaigns",              path: "/api/cron/campaigns",              schedule: "*/15 * * * *" },
  // 05:00 UTC, 08:00 Kampala: follow-up reminders, and quiet leads go stale.
  { name: "leads",                  path: "/api/cron/leads",                  schedule: "0 5 * * *" },
  // 04:30 UTC, 07:30 Kampala: yesterday's money and what to chase, by email to
  // each administrator who has not turned it off. Run again an hour later for
  // any the mail service refused; nobody gets two.
  { name: "morning-summary",        path: "/api/cron/morning-summary",        schedule: "30 4,5 * * *" },
  // 05:30 UTC, 08:30 Kampala: repairs past their promised time and purchase
  // orders past their expected date, one note a day to whoever handles them.
  { name: "overdue",                path: "/api/cron/overdue",                schedule: "30 5 * * *" },
  // 06:15 UTC, 09:15 Kampala: recurring invoices ticked to raise by themselves.
  { name: "recurring-invoices",     path: "/api/cron/recurring-invoices",     schedule: "15 6 * * *" },
  // 21:15 UTC, 00:15 Kampala: the stock books' opening entry on their first
  // day, then each day's cost of goods sold (ADR-014).
  { name: "books",                  path: "/api/cron/books",                  schedule: "15 21 * * *" },
];

if (!CRON_SECRET) {
  console.error("[scheduler] CRON_SECRET is not set — refusing to start, the cron routes would reject every call");
  process.exit(1);
}

/**
 * Minimal 5-field cron matcher: minute, hour, day-of-month, month, day-of-week.
 * Supports `*`, single values, comma lists and `*\/n` steps — everything the
 * schedules above use, and nothing more, so there is no parser to distrust.
 */
function fieldMatches(spec, value) {
  for (const part of spec.split(",")) {
    if (part === "*") return true;
    const step = part.match(/^\*\/(\d+)$/);
    if (step) {
      if (value % Number(step[1]) === 0) return true;
      continue;
    }
    const range = part.match(/^(\d+)-(\d+)$/);
    if (range) {
      if (value >= Number(range[1]) && value <= Number(range[2])) return true;
      continue;
    }
    if (Number(part) === value) return true;
  }
  return false;
}

function dueAt(schedule, date) {
  const [minute, hour, dom, month, dow] = schedule.split(/\s+/);
  return (
    fieldMatches(minute, date.getUTCMinutes())
    && fieldMatches(hour, date.getUTCHours())
    && fieldMatches(dom, date.getUTCDate())
    && fieldMatches(month, date.getUTCMonth() + 1)
    && fieldMatches(dow, date.getUTCDay())
  );
}

async function invoke(job) {
  const url = `${APP_URL}${job.path}`;
  const startedAt = Date.now();
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      signal: AbortSignal.timeout(10 * 60 * 1000),
    });
    const body = await res.text();
    const ms = Date.now() - startedAt;
    if (!res.ok) {
      console.error(`[scheduler] ${job.name} failed: HTTP ${res.status} in ${ms}ms — ${body.slice(0, 300)}`);
      return;
    }
    console.log(`[scheduler] ${job.name} ok in ${ms}ms — ${body.slice(0, 300)}`);
  } catch (error) {
    console.error(`[scheduler] ${job.name} errored after ${Date.now() - startedAt}ms:`, error?.message ?? error);
  }
}

console.log(`[scheduler] target ${APP_URL} — schedules (UTC):`);
for (const job of JOBS) console.log(`[scheduler]   ${job.schedule.padEnd(12)} ${job.name}`);

/**
 * Tick once a minute, on the minute. Runs are keyed by the minute they belong
 * to so a slow tick or a clock adjustment cannot fire the same job twice.
 */
const alreadyRan = new Set();

async function tick() {
  const now = new Date();
  const key = `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}T${now.getUTCHours()}:${now.getUTCMinutes()}`;
  for (const job of JOBS) {
    const runKey = `${job.name}@${key}`;
    if (alreadyRan.has(runKey) || !dueAt(job.schedule, now)) continue;
    alreadyRan.add(runKey);
    void invoke(job);
  }
  // Keep the guard bounded; an hour of minutes is far more than needed.
  if (alreadyRan.size > 500) alreadyRan.clear();
}

function scheduleNextTick() {
  const now = Date.now();
  const msToNextMinute = 60_000 - (now % 60_000);
  setTimeout(async () => {
    await tick();
    scheduleNextTick();
  }, msToNextMinute + 250);
}

/**
 * A once-a-day job whose time passed while this process was down (a deploy
 * restarts it, and takes about six minutes) runs at start-up instead of
 * waiting a whole day (finding 79). Only a slot missed in the last two hours
 * is caught up; the daily jobs are each safe to run twice in a day.
 */
const CATCH_UP_MS = 2 * 60 * 60 * 1000;

function dailySlotToday(schedule, now) {
  const [minute, hour, dom, month, dow] = schedule.split(/\s+/);
  if (!/^\d+$/.test(minute) || !/^\d+$/.test(hour) || dom !== "*" || month !== "*" || dow !== "*") return null;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), Number(hour), Number(minute)));
}

async function catchUp() {
  const now = new Date();
  for (const job of JOBS) {
    const slot = dailySlotToday(job.schedule, now);
    if (!slot) continue;
    const missedBy = now.getTime() - slot.getTime();
    if (missedBy > 60_000 && missedBy <= CATCH_UP_MS) {
      console.log(`[scheduler] ${job.name} was due at ${slot.toISOString()} while stopped — running it now`);
      void invoke(job);
    }
  }
}

// Catch up a daily job missed while stopped, run any job due in the current
// minute, then align to the clock.
await catchUp();
await tick();
scheduleNextTick();

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    console.log(`[scheduler] ${signal} — stopping`);
    process.exit(0);
  });
}
