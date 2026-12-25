import { AUDIENCES, type Audience } from "@/lib/duukar-audiences";
import { tradesOfferedAtSignUp } from "@/lib/trades/release";

/**
 * The business pages to show, link and list for search now. A page for a
 * trade nobody can pick yet would promise what sign up does not offer.
 * Server only: reads the database.
 */
export async function liveAudiences(): Promise<Audience[]> {
  const live = new Set((await tradesOfferedAtSignUp().catch(() => [])).map((t) => t.key));
  return AUDIENCES.filter((a) => !a.trade || a.trade === "repair" || live.has(a.trade));
}
