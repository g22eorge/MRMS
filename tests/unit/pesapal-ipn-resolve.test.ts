import { describe, expect, test } from "bun:test";

import { resolveIpnId } from "@/lib/pesapal";

const HERE = "https://duukar.com/api/webhooks/pesapal";
const OLD = "https://app.eagleinfosolutions.com/api/webhooks/pesapal";

function deps(over: Partial<Parameters<typeof resolveIpnId>[0]> = {}) {
  const registered: string[] = [];
  return {
    registered,
    d: {
      stored: null as string | null,
      wantUrl: HERE,
      list: async () => [] as { ipn_id: string; url: string; status: string }[],
      register: async (url: string) => { registered.push(url); return "new-id"; },
      ...over,
    },
  };
}

describe("which IPN id a payment uses", () => {
  test("keeps a stored id that Pesapal lists, active, at this address", async () => {
    const { d, registered } = deps({ stored: "a", list: async () => [{ ipn_id: "a", url: HERE, status: "1" }] });
    expect(await resolveIpnId(d)).toEqual({ ipnId: "a", changed: false });
    expect(registered).toEqual([]);
  });

  test("a stored id for the old address is replaced by a new registration here", async () => {
    const { d, registered } = deps({ stored: "old", list: async () => [{ ipn_id: "old", url: OLD, status: "1" }] });
    expect(await resolveIpnId(d)).toEqual({ ipnId: "new-id", changed: true });
    expect(registered).toEqual([HERE]);
  });

  test("reuses an existing active registration for this address instead of adding another", async () => {
    const { d, registered } = deps({
      stored: "old",
      list: async () => [
        { ipn_id: "old", url: OLD, status: "1" },
        { ipn_id: "here", url: HERE, status: "Active" },
      ],
    });
    expect(await resolveIpnId(d)).toEqual({ ipnId: "here", changed: true });
    expect(registered).toEqual([]);
  });

  test("an inactive registration here does not count", async () => {
    const { d, registered } = deps({ stored: "x", list: async () => [{ ipn_id: "x", url: HERE, status: "0" }] });
    expect((await resolveIpnId(d)).ipnId).toBe("new-id");
    expect(registered).toEqual([HERE]);
  });

  test("nothing stored registers one", async () => {
    const { d, registered } = deps();
    expect(await resolveIpnId(d)).toEqual({ ipnId: "new-id", changed: true });
    expect(registered).toEqual([HERE]);
  });

  test("if Pesapal's list cannot be read, the stored id is used rather than blocking the payment", async () => {
    const { d, registered } = deps({ stored: "old", list: async () => { throw new Error("down"); } });
    expect(await resolveIpnId(d)).toEqual({ ipnId: "old", changed: false });
    expect(registered).toEqual([]);
  });
});
