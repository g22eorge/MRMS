import { NextRequest, NextResponse } from "next/server";

import { deleteBlobObject, uploadJobImage } from "@/lib/blob-storage";
import { clientIpFrom } from "@/lib/client-ip";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { REQUEST_PHOTO_TYPES } from "@/lib/repair-requests/photo-rules";
import { requestFromPhotoToken } from "@/lib/repair-requests/photo-token";
import { addRequestPhoto, takesPhotos } from "@/lib/repair-requests/photos";
import { UPLOAD_TOO_LARGE_MESSAGE } from "@/lib/upload-limits";

export const dynamic = "force-dynamic";

const FULL = "This request takes no more photos.";

/**
 * One photo for a repair request just sent from the public form. There is no
 * sign-in: the token that came back with the request names it and is signed.
 */
export async function POST(request: NextRequest) {
  const rl = await checkRateLimit(`request-photo:${clientIpFrom(request.headers)}`, { limit: 30, windowMs: 60 * 60_000 });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many photos. Please try again later." }, { status: 429, headers: rateLimitHeaders(rl.retryAfterMs) });
  }

  // Checked before the photo is read, so a stranger's file is never taken in.
  const requestId = requestFromPhotoToken(request.headers.get("x-photo-token") ?? "");
  if (!requestId) return NextResponse.json({ error: "This request no longer takes photos." }, { status: 403 });
  if (!(await takesPhotos(requestId))) return NextResponse.json({ error: FULL }, { status: 409 });

  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("file");
  } catch {
    return NextResponse.json({ error: UPLOAD_TOO_LARGE_MESSAGE }, { status: 413 });
  }
  if (!(file instanceof File) || !REQUEST_PHOTO_TYPES.includes(file.type)) {
    return NextResponse.json({ error: "Only JPG, PNG or WebP photos are allowed." }, { status: 400 });
  }

  const up = await uploadJobImage(requestId, file);
  if (!up.ok) return NextResponse.json({ error: up.error }, { status: 400 });

  const kept = await addRequestPhoto(requestId, up.image).catch((error) => {
    console.error("[request photos] not saved:", error);
    return null;
  });
  if (!kept) {
    await deleteBlobObject(up.image.key);
    return NextResponse.json({ error: kept === null ? "The photo was not saved." : FULL }, { status: kept === null ? 500 : 409 });
  }
  return NextResponse.json({ ok: true });
}
