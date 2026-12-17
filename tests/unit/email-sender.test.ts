import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { DEFAULT_ALERTS_FROM, clientSenderForOrg, duukarSender, senderForOrg } from "@/lib/notifications/sender";
import { EIS_ORG_ID } from "@/lib/org";

const set = { DUUKAR_EMAIL_FROM: "Duukar <hello@duukar.com>" };

describe("who an email comes from", () => {
  test("Eagle Info's own shop keeps its sender", () => {
    expect(senderForOrg(EIS_ORG_ID, set)).toBeUndefined();
  });

  test("a Duukar business sends from duukar.com once it is set", () => {
    expect(senderForOrg("org_shop_2", set)).toBe("Duukar <hello@duukar.com>");
  });

  test("nothing changes until the domain is verified and the setting exists", () => {
    expect(senderForOrg("org_shop_2", {})).toBeUndefined();
    expect(senderForOrg("org_shop_2", { DUUKAR_EMAIL_FROM: "  " })).toBeUndefined();
    expect(duukarSender({})).toBeUndefined();
  });

  test("every outbox email path asks for the business's sender", () => {
    const outbox = readFileSync("lib/notifications/whatsapp-outbox.ts", "utf8");
    expect(outbox).toContain("senderNamedForOrg(row.orgId)");
    expect(outbox).toContain("from: await clientSenderForOrg(input.orgId)");
    expect(outbox).toContain("await clientSenderForOrg(row.orgId)");
    const docs = readFileSync("lib/notifications/whatsapp-document-outbox.ts", "utf8");
    expect(docs).toContain("from: await clientSenderForOrg(row.orgId)");
  });

  test("a client email carries the business's name on whichever address sends it (AH1c)", async () => {
    // No org: the configured address as it is, nothing to look up.
    expect(await clientSenderForOrg(null, { RESEND_ALERTS_FROM: "Duukar Alerts <alerts@example.test>" })).toBe("Duukar Alerts <alerts@example.test>");
    // Nothing configured: the default address, never an empty sender (the
    // deploy gate runs with no email settings).
    expect(await clientSenderForOrg(null, {})).toBe(DEFAULT_ALERTS_FROM);
    expect(await clientSenderForOrg(null, { RESEND_ALERTS_FROM: "  " })).toBe(DEFAULT_ALERTS_FROM);
  });
});
