import type { Metadata } from "next";

import { EIS_ORG_NAME, isCareDomain } from "@/lib/org";
import { visitorHost } from "@/lib/site-url";

/**
 * The browser tab on a page a business's clients see names that business,
 * not the product: "Track your repair | Eagle Info Solutions". Where the page
 * does not know its business (a lookup form on the shared app address), the
 * tab carries the page's own words alone.
 */
export async function clientTabTitle(page: string, orgName?: string | null): Promise<Metadata["title"]> {
  const name = orgName?.trim() || (await clientPageBusinessName());
  return { absolute: name ? `${page} | ${name}` : page };
}

/** The business a client page belongs to when the address says (care), else null. */
export async function clientPageBusinessName(): Promise<string | null> {
  return isCareDomain(await visitorHost()) ? EIS_ORG_NAME : null;
}
