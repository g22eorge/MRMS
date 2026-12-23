/**
 * A document number as a file name. Numbers carry slashes (EIS/INV/2026/11/0002),
 * which phones and mail clients either reject or turn into folders. A name may
 * carry letters a response header cannot hold, so accents are dropped and the
 * rest of those becomes a dash.
 */
export function safePdfFilename(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]+|[\\/:*?"<>|]+/g, "-");
}

/**
 * Whether a PDF opens in the browser or downloads. One rule for every PDF
 * route: it opens inline unless the address carries `?download=1`. The older
 * `?inline=0` still forces a download, so links written before this keep
 * working; `?inline=1` is simply the default now.
 */
export function pdfInline(searchParams: URLSearchParams): boolean {
  return searchParams.get("download") !== "1" && searchParams.get("inline") !== "0";
}

/**
 * Standard response for generated PDF buffers. Pass `inline=false` to force
 * download; default renders inline (mobile share options). The file name is
 * always made safe here, so a caller cannot send a slash by forgetting to.
 */
export function pdfAttachmentResponse(buffer: Buffer | Uint8Array, name: string, inline = true) {
  const filename = safePdfFilename(name);
  const bytes = buffer instanceof Buffer ? new Uint8Array(buffer) : buffer;
  return new Response(new Blob([bytes as BlobPart], { type: "application/pdf" }), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
    },
  });
}

export function pdfGenerationErrorResponse(message: string, status = 500) {
  return Response.json({ error: message }, { status });
}

/** Map generator errors to HTTP status codes for job document routes. */
export function jobPdfErrorStatus(message: string): number {
  if (/not found/i.test(message)) return 404;
  if (/only be generated|only after|read-only|disabled until/i.test(message)) {
    return /read-only|disabled until/i.test(message) ? 402 : 409;
  }
  if (/forbidden/i.test(message)) return 403;
  return 500;
}
