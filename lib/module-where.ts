import type { OrgModule, Prisma } from "@prisma/client";

/**
 * The organisations that have `module` switched on, as a filter for the
 * scheduled jobs, which run across every organisation and so cannot use the
 * page and action gates. No grants at all means an organisation from before
 * modules were chosen, which has everything (see getOrgModules).
 */
export function orgsWithModule(module: OrgModule): Prisma.OrganizationWhereInput {
  return { OR: [{ moduleGrants: { none: {} } }, { moduleGrants: { some: { module } } }] };
}
