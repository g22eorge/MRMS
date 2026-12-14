import { expect, type APIRequestContext } from "@playwright/test";

const baseUrl = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const password = process.env.E2E_SEED_PASSWORD ?? "password123";

/** Signs in as a seeded account, waiting out the limit of ten sign-ins a minute. */
export async function signInAs(request: APIRequestContext, role: string) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await request.post(`${baseUrl}/api/login`, { data: { email: `${role}@eagle.test`, password }, headers: { origin: baseUrl } });
    if (res.status() !== 429) {
      expect(res.ok(), `sign in as ${role}`).toBeTruthy();
      return;
    }
    await new Promise((done) => setTimeout(done, Math.min(Number(res.headers()["retry-after"]) || 20, 65) * 1000));
  }
  throw new Error(`sign in as ${role}: still rate limited`);
}
