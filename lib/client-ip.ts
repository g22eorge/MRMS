/**
 * The address a request came from, for rate limiting and logs.
 *
 * The edge proxy sets `X-Real-IP` to the address it accepted the connection
 * from, and appends that same address to whatever `X-Forwarded-For` the caller
 * sent. So `X-Real-IP`, or failing that the LAST forwarded entry, is the proxy's
 * word; every earlier forwarded entry is the caller's own claim and must not
 * key anything. This is the one place that rule is written.
 */
type HeaderBag = { get(name: string): string | null };

export function clientIpFrom(headers: HeaderBag): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const hops = forwarded.split(",").map((hop) => hop.trim()).filter(Boolean);
    const last = hops[hops.length - 1];
    if (last) return last;
  }
  return "unknown";
}
