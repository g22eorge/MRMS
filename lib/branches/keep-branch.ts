/**
 * Keeps the branch a list was showing (?branch=<id>, ADR-012) on the address
 * a server action sends the person back to. The form carries it as a hidden
 * `branch` field. This is only the next page's address: that page checks the
 * id again (resolveBranchView), and the action itself still limits by the
 * signed-in person, never by this value.
 */
export function withBranchParam(href: string, formData: FormData): string {
  const raw = String(formData.get("branch") ?? "").trim();
  if (!raw || !/^[A-Za-z0-9_-]{1,64}$/.test(raw)) return href;
  const [path, hash] = href.split("#", 2);
  const joined = `${path}${path.includes("?") ? "&" : "?"}branch=${encodeURIComponent(raw)}`;
  return hash === undefined ? joined : `${joined}#${hash}`;
}
