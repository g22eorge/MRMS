/** Photos a client may attach to one repair request (owner, 2026-12-14). */
export const MAX_REQUEST_PHOTOS = 3;
/** A photo whose request has not become a job is deleted after this long (owner, 2026-12-14). */
export const REQUEST_PHOTO_DAYS = 30;
/** Not HEIC: told this list, an iPhone sends its photos as JPEG. */
export const REQUEST_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
