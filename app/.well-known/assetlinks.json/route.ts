import { assetLinksFor } from "@/lib/android-app";

// Read by Android to check the Duukar app may open this site full-screen.
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return Response.json(assetLinksFor(request.headers.get("host")), {
    headers: { "cache-control": "public, max-age=3600" },
  });
}
