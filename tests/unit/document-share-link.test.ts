import { beforeAll, describe, expect, test } from "bun:test";

import { documentLinkToken, documentLinkUrl, isShareableKind, readDocumentLinkToken } from "@/lib/documents/share-link";

beforeAll(() => {
  process.env.BETTER_AUTH_SECRET ??= "test-only-secret-for-document-links-0123456789";
});

const now = new Date("2026-12-19T09:00:00Z");

describe("a document link", () => {
  test("opens the document it was made for", () => {
    const { token, expiresAt } = documentLinkToken({ orgId: "org_eis_01", kind: "invoice", id: "inv_1", preparedBy: "George", now });
    expect(expiresAt.toISOString()).toBe("2027-01-18T09:00:00.000Z");
    expect(readDocumentLinkToken(token, now)).toEqual({ status: "ok", orgId: "org_eis_01", kind: "invoice", id: "inv_1", preparedBy: "George", issuedAt: now });
  });

  test("carries when it was made, so a business can cancel older links (owner, 2026-12-20)", () => {
    const { token } = documentLinkToken({ orgId: "org_eis_01", kind: "invoice", id: "inv_1", now });
    const check = readDocumentLinkToken(token, now);
    expect(check.status === "ok" && check.issuedAt.toISOString()).toBe(now.toISOString());
  });

  test("is not made for internal documents", () => {
    expect(isShareableKind("invoice")).toBe(true);
    expect(isShareableKind("purchase_order")).toBe(true);
    for (const kind of ["supplier_bill", "goods_received", "purchase_request"]) expect(isShareableKind(kind)).toBe(false);
  });

  test("stops working when it expires", () => {
    const { token } = documentLinkToken({ orgId: "org_eis_01", kind: "invoice", id: "inv_1", now, days: 1 });
    expect(readDocumentLinkToken(token, new Date("2026-12-20T09:00:01Z"))).toEqual({ status: "expired" });
  });

  test("cannot be changed to reach another document", () => {
    const { token } = documentLinkToken({ orgId: "org_eis_01", kind: "invoice", id: "inv_1", now });
    const [, signature] = token.split(".");
    const other = Buffer.from(JSON.stringify({ o: "org_eis_01", k: "invoice", i: "inv_2", e: 9_999_999_999 })).toString("base64url");
    expect(readDocumentLinkToken(`${other}.${signature}`, now)).toEqual({ status: "invalid" });
    expect(readDocumentLinkToken("nonsense", now)).toEqual({ status: "invalid" });
    expect(readDocumentLinkToken(`${token}.x`, now)).toEqual({ status: "invalid" });
  });

  test("is built on the business's own address", () => {
    expect(documentLinkUrl("org_eis_01", "abc.def", { NEXT_PUBLIC_APP_URL: "https://care.eagleinfosolutions.com/" })).toBe(
      "https://care.eagleinfosolutions.com/doc/abc.def",
    );
    expect(documentLinkUrl("org_eis_01", "abc.def", {})).toBeNull();
  });
});
