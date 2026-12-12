/** A business that saved no branding still prints its own name and code. */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { getDocumentBrandingSettings, updateBranding } from "@/lib/document-branding";

import { createOrg, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let name = "";
let slug = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "blank-brand")).id;
  ({ name, slug } = await db.organization.findUniqueOrThrow({ where: { id: orgId }, select: { name: true, slug: true } }));
});
afterAll(teardownTestDb);

test("with nothing saved, the account's name and its own code are used", async () => {
  const settings = await getDocumentBrandingSettings(orgId);
  expect(settings.companyName).toBe(name);
  expect(settings.signatureCompanyLabel).toBe(`Signed by: ${name}`);
  expect(settings.quotePrefix).toBe(slug.toUpperCase());
  expect(JSON.stringify(settings)).not.toMatch(/eagle/i);
});

test("a saved name wins", async () => {
  await updateBranding(orgId, { companyTagline: "Repairs" });
  expect((await getDocumentBrandingSettings(orgId)).companyName).toBe(name);
  await updateBranding(orgId, { companyName: "Kato Repairs" });
  expect((await getDocumentBrandingSettings(orgId)).companyName).toBe("Kato Repairs");
});
