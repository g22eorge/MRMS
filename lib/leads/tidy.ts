/**
 * A lead's two names, tidied as they are saved: the person and their company.
 * The rules live in lib/names/tidy.ts and are the same for clients.
 */
export {
  planPersonAndCompanyTidy as planNameTidy,
  tidyCompanyName,
  tidyPersonAndCompany as tidyLeadNames,
  tidyPersonName,
  type PersonAndCompany as LeadNames,
} from "@/lib/names/tidy";
