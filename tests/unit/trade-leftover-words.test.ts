import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

import { buildCommandPaletteQuickActions } from "@/lib/command-palette/quick-actions";
import { MODULE_DESCRIPTIONS, TRADE_JOBS_DESCRIPTION } from "@/lib/module-catalog";

/**
 * The last repair words a trade business met on staff screens (staging
 * assessment, 23 December): the job page's phone menu, the quotation page,
 * the field visit note, the command palette and the jobs module line. Repair
 * keeps every word it had.
 */

const read = (p: string) => readFileSync(p, "utf8");
const admin = { role: "ADMIN" as const, permissions: [] as string[] };

describe("trade businesses meet no repair words on staff screens", () => {
  it("the command palette speaks the trade's words, and repair's are unchanged", () => {
    const repair = buildCommandPaletteQuickActions(admin);
    const tailor = buildCommandPaletteQuickActions(admin, { item: "garment", module: "Garments" });

    const newJob = (list: typeof repair) => list.find((a) => a.id === "new-job");
    const jobs = (list: typeof repair) => list.find((a) => a.id === "jobs");
    expect(newJob(repair)?.description).toBe("Capture a new repair intake");
    expect(jobs(repair)?.description).toBe("Repair job queue");
    expect(newJob(tailor)?.description).toBe("Book in a new garment");
    expect(jobs(tailor)?.description).toBe("Garments queue");
    for (const action of tailor) {
      expect(`${action.description ?? ""} ${(action.keywords ?? []).join(" ")}`.toLowerCase()).not.toContain("repair");
    }
  });

  it("the jobs module has one trade line, and repair keeps its own", () => {
    expect(MODULE_DESCRIPTIONS.JOBS).toBe("Repair jobs from intake to handover");
    expect(TRADE_JOBS_DESCRIPTION.toLowerCase()).not.toContain("repair");
    expect(read("components/settings/OrgModuleControls.tsx")).toContain("TRADE_JOBS_DESCRIPTION");
    expect(read("app/(onboarding)/onboarding/OnboardingForm.tsx")).toContain("TRADE_JOBS_DESCRIPTION");
  });

  it("the job page's phone menu follows the section titles", () => {
    const page = read("components/jobs/JobDetailTabs.tsx");
    expect(page).toContain('{staged ? "Work log" : "Repair log"}\n                </button>');
    expect(page).toContain("                  {workTitle}\n                </button>");
    // A clearing agent releases a consignment; nobody collects it.
    expect(page).toContain('{tradeHasItem ? "Client collected" : "Released to client"}');
  });

  it("field visit notes and the quotation page name the trade's item", () => {
    const completion = read("app/(app)/field/visit-completion.ts");
    expect(completion).not.toContain("note: `Device delivered");
    expect(completion).not.toContain("note: `Device collected");
    expect(completion).toContain('orgTrade.stages ? orgTrade.template.words.item : "device"');
    expect(read("app/(app)/documents/quotations/[id]/page.tsx")).toContain('(orgTrade.stages ? "Job" : "Repair job")');
  });

  it("a trade without warranty cannot open or settle a warranty claim", () => {
    const actions = read("app/(app)/jobs/[id]/warranty-actions.ts");
    expect(actions.match(/if \(tradeHasNoWarranty\(org\)\) return NO_WARRANTY;/g)?.length).toBe(3);
  });
});
