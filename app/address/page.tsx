import { redirect } from "next/navigation";

import { EIS_ORG_ID } from "@/lib/org";
import { prisma } from "@/lib/prisma";
import { companyAddressTarget } from "@/lib/public-site";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

export default async function AddressRedirect() {
  const branding = await prisma.documentBrandingSettings
    .findFirst({ where: { orgId: EIS_ORG_ID }, select: { companyAddressLine1: true, companyAddressLine2: true } })
    .catch(readFailed("address/page.tsx", null));
  redirect(companyAddressTarget(branding, process.env.NEXT_PUBLIC_COMPANY_ADDRESS));
}
