import { describe, expect, test } from "bun:test";

import { robotCheckOn, robotCheckPassed, robotCheckSiteKey } from "@/lib/auth/robot-check";

const ON = { TURNSTILE_SITE_KEY: "0x4AAA", TURNSTILE_SECRET_KEY: "0x4BBB" } as NodeJS.ProcessEnv;

function cloudflareSays(success: boolean, status = 200): typeof fetch {
  return (async () => new Response(JSON.stringify({ success }), { status })) as unknown as typeof fetch;
}

describe("the robot check on sign-up", () => {
  test("is off until both keys are set", () => {
    expect(robotCheckOn({} as NodeJS.ProcessEnv)).toBe(false);
    expect(robotCheckOn({ TURNSTILE_SITE_KEY: "0x4AAA" } as NodeJS.ProcessEnv)).toBe(false);
    expect(robotCheckOn(ON)).toBe(true);
    expect(robotCheckSiteKey(ON)).toBe("0x4AAA");
  });

  test("lets a sign-up through when Cloudflare says it passed", async () => {
    expect(await robotCheckPassed("answer", "1.2.3.4", cloudflareSays(true), ON)).toBe(true);
  });

  test("refuses a missing, failed or oversized answer", async () => {
    expect(await robotCheckPassed(null, null, cloudflareSays(true), ON)).toBe(false);
    expect(await robotCheckPassed("answer", null, cloudflareSays(false), ON)).toBe(false);
    expect(await robotCheckPassed("x".repeat(3000), null, cloudflareSays(true), ON)).toBe(false);
  });

  test("refuses when Cloudflare cannot be reached, so a script cannot slip through", async () => {
    const down = (async () => { throw new Error("network"); }) as unknown as typeof fetch;
    expect(await robotCheckPassed("answer", null, down, ON)).toBe(false);
    expect(await robotCheckPassed("answer", null, cloudflareSays(true, 502), ON)).toBe(false);
  });

  test("asks nothing while it is off", async () => {
    expect(await robotCheckPassed(null, null, cloudflareSays(false), {} as NodeJS.ProcessEnv)).toBe(true);
  });
});
