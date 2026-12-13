import { describe, it, expect } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { attentionKey, closedCookieValue, readClosed } from "@/lib/platform/attention-closed";
import { PlanMix, PlatformOverview } from "@/app/(platform)/platform/PlatformOverview";

/**
 * The console's summary answers three questions in order: does anything need
 * the operator, what is coming in, and who is using it. These pin the wording
 * each state produces, since the page cannot be opened without a platform
 * admin account.
 */
const base = {
  attention: [],
  mrr: 0,
  payingCount: 0,
  atRiskMrr: 0,
  collectedThisMonth: 0,
  collectedAllTime: 0,
  trialsRunning: 0,
  trialsEndingSoon: 0,
  trialsExpired: 0,
  signedInThisWeek: 0,
  activeOrgCount: 0,
  totalUsers: 0,
  newThisMonth: 0,
};

describe("closing a row", () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ id: `o${i}`, name: `Shop ${i}`, rank: 1 as const, reason: "Trial ended", detail: "long ago", since: 1 }));

  it("shows five of a hundred, with a way to see or close them all", () => {
    const html = renderToStaticMarkup(<PlatformOverview {...base} attention={many} />);
    expect(html).toContain("100 to look at");
    expect(html.match(/aria-label="Close: /g)).toHaveLength(5);
    expect(html).toContain("Show all 100");
    expect(html).toContain("Close all 100");
  });

  it("leaves a closed row out until what it is about changes", () => {
    const closed = [attentionKey("o0", "Trial ended", 1)];
    const html = renderToStaticMarkup(<PlatformOverview {...base} attention={[many[0]]} closed={closed} />);
    expect(html).not.toContain("Shop 0");
    expect(html).toContain("Nothing new");
    expect(html).toContain("Bring back 1 closed");
    const extended = renderToStaticMarkup(<PlatformOverview {...base} attention={[{ ...many[0], since: 2 }]} closed={closed} />);
    expect(extended).toContain("Shop 0");
  });

  it("forgets a closed row that has gone, and keeps a hundred in one cookie", () => {
    const keys = many.map((m) => attentionKey(m.id, m.reason, 1));
    expect(new Set(keys).size).toBe(100);
    expect(closedCookieValue(["gone", keys[0]], keys)).toBe(keys[0]);
    expect(closedCookieValue(keys, keys).length).toBeLessThan(3500);
    expect(readClosed(closedCookieValue(keys, keys))).toEqual(keys);
    expect(readClosed("<script>")).toEqual([]);
  });
});

describe("PlatformOverview", () => {
  it("says so plainly when nothing needs attention", () => {
    const html = renderToStaticMarkup(<PlatformOverview {...base} />);
    expect(html).toContain("All clear");
    expect(html).toContain("No payment is overdue");
  });

  it("lists what needs attention worst first, each linking to its organisation", () => {
    const html = renderToStaticMarkup(
      <PlatformOverview
        {...base}
        attention={[
          { id: "org-trial", name: "Trial Co", rank: 2, reason: "Trial ending", detail: "in 3 days" },
          { id: "org-due", name: "Late Co", rank: 0, reason: "Payment overdue", detail: "Duukar Pro" },
          { id: "org-lapsed", name: "Lapsed Co", rank: 1, reason: "Trial ended", detail: "12 days ago" },
        ]}
      />,
    );
    expect(html).toContain("3 to look at");
    expect(html.indexOf("Late Co")).toBeLessThan(html.indexOf("Lapsed Co"));
    expect(html.indexOf("Lapsed Co")).toBeLessThan(html.indexOf("Trial Co"));
    expect(html).toContain('href="/platform/orgs/org-due"');
  });

  it("folds the notes that are not urgent and leaves them out of the count", () => {
    const html = renderToStaticMarkup(
      <PlatformOverview
        {...base}
        attention={[{ id: "org-low", name: "Low Co", rank: 2, minor: true, reason: "Plan below modules", detail: "On Duukar" }]}
      />,
    );
    expect(html).toContain("All clear");
    expect(html).toContain("1 business uses modules above what the plan covers");
    expect(html).toContain("<details");
    expect(html).toContain("Low Co");
  });

  it("shows recurring revenue with what is at risk, and trials with what has lapsed", () => {
    const html = renderToStaticMarkup(
      <PlatformOverview
        {...base}
        mrr={139_700}
        payingCount={3}
        atRiskMrr={39_900}
        trialsRunning={4}
        trialsEndingSoon={1}
        trialsExpired={2}
        signedInThisWeek={5}
        activeOrgCount={9}
        totalUsers={46}
        newThisMonth={0}
      />,
    );
    expect(html).toContain("3 paying customers");
    expect(html).toContain("more is overdue");
    expect(html).toContain("1 end within 7 days");
    expect(html).toContain("2 ended without converting");
    expect(html).toContain("5 of 9");
    expect(html).toContain("no new businesses this month");
  });

  it("shows an unknown sign-in count as unknown, not as zero", () => {
    const html = renderToStaticMarkup(<PlatformOverview {...base} signedInThisWeek={null} activeOrgCount={9} />);
    expect(html).toContain("—");
    expect(html).not.toContain("0 of 9");
  });

  it("draws one plan bar with a labelled count per plan", () => {
    const html = renderToStaticMarkup(
      <PlanMix
        planMix={[
          { plan: "STARTER", count: 2 },
          { plan: "STANDARD", count: 2 },
          { plan: "GROWTH", count: 4 },
          { plan: "PREMIUM", count: 0 },
          { plan: "ENTERPRISE", count: 1 },
        ]}
      />,
    );
    expect(html).toContain("9 active");
    expect(html).toContain("width:44.4");
    for (const label of ["Duukar", "Duukar Plus", "Duukar Pro", "Duukar Max", "Duukar ProMax"]) expect(html).toContain(label);
  });
});
