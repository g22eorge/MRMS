import { redirect } from "next/navigation";

import { EIS_ORG_ID } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { companySiteTarget } from "@/lib/public-site";

export const dynamic = "force-dynamic";

export default async function CompanyRedirect() {
  const branding = await prisma.documentBrandingSettings
    .findFirst({ where: { orgId: EIS_ORG_ID }, select: { companyWebsite: true } })
    .catch(() => null);
  redirect(companySiteTarget(branding, process.env.NEXT_PUBLIC_COMPANY_SITE_URL));
}
