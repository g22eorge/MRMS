import { Suspense } from "react";

import { recordRef, type RecordKind } from "@/lib/routing/record-ref";

import { SwapAddress } from "./SwapAddress";

/**
 * Put on a record page, after the page has decided the viewer may see the
 * record: shows the record's readable reference in the address bar in place of
 * its database id. Links inside the app may still carry the id; either opens
 * the page.
 */
export async function RecordAddress({ kind, id, orgId }: { kind: RecordKind; id: string; orgId: string | null | undefined }) {
  const ref = await recordRef(kind, id, orgId);
  if (!ref || ref === id) return null;
  return (
    <Suspense fallback={null}>
      <SwapAddress from={id} to={ref} />
    </Suspense>
  );
}
