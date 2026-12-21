import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import { leakCount, passwordIsLeaked } from "@/lib/auth/leaked-password";

const ON = {} as NodeJS.ProcessEnv;
const sha = (p: string) => createHash("sha1").update(p).digest("hex").toUpperCase();

function service(body: string, seen: string[] = [], status = 200): typeof fetch {
  return (async (url: string) => {
    seen.push(String(url));
    return new Response(body, { status });
  }) as unknown as typeof fetch;
}

describe("a password someone chooses", () => {
  test("is refused when it appears in a leak list", async () => {
    const h = sha("password123");
    expect(await passwordIsLeaked("password123", service(`${h.slice(5)}:2254650\r\nABC:1`), ON)).toBe(true);
  });

  test("sends only the first five characters of its hash", async () => {
    const seen: string[] = [];
    await passwordIsLeaked("a-long-unusual-phrase", service("", seen), ON);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(`https://api.pwnedpasswords.com/range/${sha("a-long-unusual-phrase").slice(0, 5)}`);
    expect(seen[0]).not.toContain("a-long-unusual-phrase");
  });

  test("is allowed when it is not in the list, or padding lines list it with zero", async () => {
    const h = sha("Kampala-Nalubega-L28");
    expect(await passwordIsLeaked("Kampala-Nalubega-L28", service("0000:3\r\n1111:5"), ON)).toBe(false);
    expect(await passwordIsLeaked("Kampala-Nalubega-L28", service(`${h.slice(5)}:0`), ON)).toBe(false);
  });

  test("is allowed when the service cannot be reached, so sign-up never stops", async () => {
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await passwordIsLeaked("password123", down, ON)).toBe(false);
    expect(await passwordIsLeaked("password123", service("", [], 503), ON)).toBe(false);
  });

  test("is not checked when the check is off", async () => {
    const seen: string[] = [];
    expect(await passwordIsLeaked("password123", service("x", seen), { PASSWORD_LEAK_CHECK: "off" } as NodeJS.ProcessEnv)).toBe(false);
    expect(seen).toHaveLength(0);
  });

  test("reads counts case blind", () => {
    expect(leakCount("abcdef:12\nFFFF:1", "ABCDEF")).toBe(12);
  });
});
