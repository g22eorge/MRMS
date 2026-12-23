"use client";

import { useEffect, useState } from "react";

import type { CreditStanding } from "@/lib/commercial/credit-words";

/** What the chosen client owes against their limit; null when they have none. */
export function useCreditStanding(clientId: string | null, exceptInvoiceId?: string): CreditStanding | null {
  const [loaded, setLoaded] = useState<{ clientId: string; standing: CreditStanding | null } | null>(null);
  useEffect(() => {
    if (!clientId) return;
    let live = true;
    const query = new URLSearchParams({ clientId, ...(exceptInvoiceId ? { invoiceId: exceptInvoiceId } : {}) });
    fetch(`/api/clients/credit?${query}`)
      .then((res) => (res.ok ? res.json() : { standing: null }))
      .then((data: { standing: CreditStanding | null }) => live && setLoaded({ clientId, standing: data.standing }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [clientId, exceptInvoiceId]);
  return loaded && loaded.clientId === clientId ? loaded.standing : null;
}
