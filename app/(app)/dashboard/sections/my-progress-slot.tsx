import { cache, type ReactNode } from "react";

/**
 * Where the signed-in person's own leads and targets go on their dashboard.
 *
 * The dashboard page knows whose targets to show; each dashboard knows where
 * its title is. The page puts the box here, and the title block
 * (DashboardHero) shows it straight under the title, so the page no longer
 * opens on the box before its own heading. A dashboard without DashboardHero
 * puts <MyProgressSlot /> under its heading itself. One store per request.
 */
const store = cache((): { node: ReactNode } => ({ node: null }));

export function fillMyProgressSlot(node: ReactNode) {
  store().node = node;
}

export function MyProgressSlot() {
  return <>{store().node}</>;
}
