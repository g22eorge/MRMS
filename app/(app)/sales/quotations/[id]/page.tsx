export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";

// A quotation has one page, under Documents. Old links and bookmarks to the
// Sales address land there with the same reference.
export default async function SalesQuotationRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/documents/quotations/${encodeURIComponent(id)}`);
}
