import { expect, test, type BrowserContext } from "@playwright/test";

/**
 * Every link a signed-in person can click opens a working page.
 *
 * On 2026-12-08 the Reports page failed for everyone (a raw query compared an
 * enum column with text) and every check passed, because no test opened it.
 * This one signs in as each seeded role, starts at the dashboard, and follows
 * every link it finds, two clicks deep, opening at most a few addresses of
 * each shape (/jobs/<one job>, not every job). A page fails when it shows the
 * error screen, the not-found screen, answers 500, or sends the person back
 * (to the dashboard, or to the section above the page they asked for).
 *
 * The accounts are the ones `bun run seed` creates, as CI runs it.
 */

const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const password = process.env.E2E_SEED_PASSWORD ?? "password123";
const ROLES = (process.env.E2E_LINK_ROLES ?? "admin,manager,ops,frontdesk,tech1,exttech,finance,sales").split(",");

/** Links that change something or leave the app. Opening them is not a check. */
const SKIP = /sign-?out|logout|\/api\/|delete|void|send|approve|reject|cancel|download|export|print|\.pdf$|\.csv$|\.xlsx$/i;
const ERROR_SCREEN = /Something went wrong|Authentication error|Platform error|Application error|Unhandled Runtime Error/i;
const NOT_FOUND = /This page could not be found|\b404\b[\s\S]{0,80}not found/i;
const PER_SHAPE = 2;
const DEPTH = 2;

/** /jobs/JOB-2026-12-0001 and /jobs/cmx... are the same shape. */
function shape(path: string): string {
  return path
    .split("/")
    .map((s) => (/\d/.test(s) && s.length > 3 ? ":id" : s))
    .join("/");
}

/**
 * A link that turned the person away: they landed on the dashboard, the home
 * page, or a page above the one asked for (/finance/setup -> /finance). Moving
 * deeper or sideways inside one record is not a bounce: /settings opens on its
 * first tab, and /jobs/<id> settles on /jobs/<job number>.
 */
function bounced(asked: string, landed: string): boolean {
  const a = asked.replace(/\/$/, "") || "/";
  const l = landed.replace(/\/$/, "") || "/";
  if (a === l || a === "/") return false;
  if (l === "/dashboard" || l === "/" || l === "/login") return true;
  return a.startsWith(`${l}/`);
}

/**
 * Sign-in allows ten a minute from one address (app/api/login), and this file
 * signs in eight times after the other suites have signed in too. When the
 * limit answers 429, wait out the window it names and try again.
 */
async function signIn(context: BrowserContext, email: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await context.request.post(`${baseUrl}/api/login`, {
      data: { email, password },
      headers: { origin: baseUrl },
    });
    if (res.status() !== 429) {
      expect(res.ok(), `sign in as ${email}`).toBeTruthy();
      return;
    }
    const wait = Number(res.headers()["retry-after"]) || 20;
    await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 65) * 1000));
  }
  throw new Error(`sign in as ${email}: still rate limited`);
}

for (const role of ROLES) {
  test(`every link opens for ${role}`, async ({ browser }) => {
    test.setTimeout(15 * 60_000);
    const context = await browser.newContext({ baseURL: baseUrl });
    // The notification bell asks the server on every page, and two hundred
    // pages a minute would trip the API's 100-a-minute limit (proxy.ts). This
    // test is about pages, so the bell gets an empty list from here.
    await context.route("**/api/notifications?**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ notifications: [], unreadCount: 0 }) }),
    );
    await signIn(context, `${role}@eagle.test`);
    const page = await context.newPage();

    const queued = new Set<string>(["/dashboard"]);
    const perShape = new Map<string, number>();
    let frontier: Array<{ path: string; from: string }> = [{ path: "/dashboard", from: "(start)" }];
    const failures: string[] = [];

    for (let depth = 0; depth <= DEPTH && frontier.length; depth++) {
      const next: typeof frontier = [];
      for (const { path, from } of frontier) {
        // A page that settles on its canonical address (/jobs/<id> to
        // /jobs/<job number>) can abort the first navigation; what counts is
        // where it lands.
        const res = await page.goto(path, { waitUntil: "domcontentloaded" }).catch(async (error: Error) => {
          if (!/ERR_ABORTED/.test(error.message)) throw error;
          await page.waitForLoadState("domcontentloaded");
          return null;
        });
        const text = await page.locator("body").innerText().catch(() => "");
        const status = res?.status() ?? 200;
        if (status >= 500 || ERROR_SCREEN.test(text) || NOT_FOUND.test(text)) {
          failures.push(`${path} (linked from ${from}): ${status} ${(text.match(ERROR_SCREEN) ?? text.match(NOT_FOUND) ?? [""])[0]}`);
          continue;
        }
        const landed = new URL(page.url()).pathname;
        if (bounced(new URL(path, baseUrl).pathname, landed)) {
          failures.push(`${path} (linked from ${from}): sent back to ${landed}`);
          continue;
        }
        if (depth === DEPTH) continue;
        const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href") ?? "")).catch((error: Error) => {
          // Say which page moved on its own, rather than only that one did.
          throw new Error(`${path} (linked from ${from}) moved to ${page.url()} while its links were read: ${error.message}`);
        });
        for (const href of hrefs) {
          if (!href.startsWith("/") || href.startsWith("//")) continue;
          const url = new URL(href, baseUrl);
          const key = url.pathname + url.search;
          if (SKIP.test(url.pathname) || queued.has(key)) continue;
          const s = shape(url.pathname);
          const n = perShape.get(s) ?? 0;
          if (n >= PER_SHAPE) continue;
          perShape.set(s, n + 1);
          queued.add(key);
          next.push({ path: key, from: path });
        }
      }
      frontier = next;
    }

    await context.close();
    expect(failures, `pages that did not open for ${role}`).toEqual([]);
  });
}
