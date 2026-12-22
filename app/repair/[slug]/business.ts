import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { EIS_ORG_ID, isCareDomain } from "@/lib/org";
import { businessForPublicForm } from "@/lib/repair-requests/public-form";

/**
 * The business behind /repair/<slug> and its poster, with what the page shows
 * of it. Not found when it has no form, and for any business but Eagle on
 * care, which is Eagle's own site.
 */
export async function publicBusiness(slug: string) {
  const org = await businessForPublicForm(decodeURIComponent(slug).toLowerCase());
  if (!org) notFound();
  if (org.id !== EIS_ORG_ID && isCareDomain((await headers()).get("host"))) notFound();
  const branding = await getDocumentBrandingSettings(org.id).catch(() => null);
  return {
    org,
    name: branding?.companyName?.trim() || org.name,
    logo: branding?.companyLogoUrl || null,
    address: [branding?.companyAddressLine1, branding?.companyAddressLine2].map((l) => l?.trim()).filter(Boolean).join(", "),
    contacts: branding?.companyContacts?.trim() || "",
  };
}
