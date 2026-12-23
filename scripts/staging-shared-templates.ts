/**
 * Staging only: adds the shared client message templates that production
 * holds, so staging sends the same wording. Changes no row that exists.
 * Run by .github/workflows/deploy-staging.yml in the migrate image, after the
 * migrations: `bun scripts/staging-shared-templates.ts`.
 */
import { addMissingSharedTemplates } from "@/lib/notifications/shared-templates";
import { prisma } from "@/lib/prisma";

const added = await addMissingSharedTemplates(prisma);
console.log(`shared message templates added: ${added}`);
await prisma.$disconnect();
