"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { shrinkPhoto } from "@/lib/photos/shrink";

/** Keeps the supplier's invoice (a PDF or a photo of it) with a bill. */
export function BillFileUpload({ billId }: { billId: string }) {
  return <PaperUpload endpoint="/api/procurement/bill-files" field="billId" id={billId} saved="File kept with the bill" />;
}

/** Keeps the receipt or invoice (a PDF or a photo of it) with an expense. */
export function ExpenseFileUpload({ expenseId }: { expenseId: string }) {
  return <PaperUpload endpoint="/api/finance/expense-files" field="expenseId" id={expenseId} saved="File kept with the expense" />;
}

function PaperUpload({ endpoint, field, id, saved }: { endpoint: string; field: string; id: string; saved: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function send(file: File) {
    setBusy(true);
    try {
      // A phone photo is shrunk before it is sent; a PDF goes as it is.
      const ready = file.type.startsWith("image/") ? await shrinkPhoto(file) : file;
      const form = new FormData();
      form.set(field, id);
      form.set("file", ready, file.type.startsWith("image/") ? ready.name : file.name);
      const res = await fetch(endpoint, { method: "POST", body: form });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast.error(body.error ?? "The file was not saved.");
        return;
      }
      toast.success(saved);
      router.refresh();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <label className={`inline-flex cursor-pointer items-center rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)] ${busy ? "pointer-events-none opacity-60" : ""}`}>
      {busy ? "Saving…" : "Add file"}
      <input
        ref={input}
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void send(file);
        }}
      />
    </label>
  );
}
