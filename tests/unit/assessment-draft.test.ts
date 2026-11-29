import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

// The repair report's AI draft failed without a word: it read the key from the
// environment only (the console-saved key, which the AI Guide uses, was never
// seen), and on any failure it saved a blank report and returned to the page.
describe("assessment AI draft", () => {
  const ai = readFileSync("lib/ai/assessment.ts", "utf8");
  const actions = readFileSync("app/(app)/jobs/[id]/assessment-actions.ts", "utf8");

  it("uses the same key as the AI Guide: console first, then environment", () => {
    expect(ai).toContain("const apiKey = await getAnthropicApiKey();");
    expect(ai).not.toContain("process.env.ANTHROPIC_API_KEY");
  });

  it("names a rejected key, a missing model and rate limits", () => {
    expect(ai).toContain("Anthropic.AuthenticationError");
    expect(ai).toContain("Anthropic.NotFoundError");
    expect(ai).toContain("Anthropic.RateLimitError");
  });

  it("tells the user why a draft failed, back on the Assessment tab", () => {
    expect(actions).toContain("if (!ai.ok) redirect(`/jobs/${jobId}?tab=assessment&error=${encodeURIComponent(ai.error)}`);");
    const tabs = readFileSync("components/jobs/JobDetailTabs.tsx", "utf8");
    expect(tabs).toContain('t === "assessment" && assessmentSlot');
  });

  it("fills an empty unpublished report instead of stacking blanks", () => {
    expect(actions).toContain("if (emptyDraft) {");
    expect(actions).toContain("} else if (!latest) {");
  });
});
