"use client";

import Image from "next/image";

import { FILE_INPUT_CLASS } from "@/components/ui/form-field";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import type { PhotosAllowed } from "@/lib/jobs/photo-access";
import { shrinkPhoto } from "@/lib/photos/shrink";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

type Photo = {
  id: string;
  label: string | null;
  visibility?: string | null;
};

export function PhotoUploader({
  jobId,
  photos,
  canAdd,
  canDelete,
  canManageVisibility = false,
}: {
  jobId: string;
  photos: Photo[];
  canAdd: PhotosAllowed;
  canDelete: boolean;
  canManageVisibility?: boolean;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [isPending, startTransition] = useTransition();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  // Job photos are client-visible by default. Controlled (not a plain checkbox)
  // because an unticked checkbox submits nothing, so the server could not tell
  // "left at the default" apart from "deliberately unticked".
  const [clientVisible, setClientVisible] = useState(true);

  function handleDelete(photoId: string) {
    startTransition(async () => {
      const res = await fetch(`/api/upload?id=${photoId}`, { method: "DELETE" });
      if (!res.ok) {
        toast.error("Delete failed");
        return;
      }
      router.refresh();
    });
  }

  function toggleVisibility(photoId: string, next: "CLIENT" | "INTERNAL") {
    startTransition(async () => {
      const res = await fetch(`/api/upload?id=${photoId}&visibility=${next}`, { method: "PATCH" });
      if (!res.ok) {
        toast.error("Could not update visibility");
        return;
      }
      toast.success(next === "CLIENT" ? "Now visible to the client" : "Hidden from the client");
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <ConfirmDialog
        open={confirmDeleteId !== null}
        title="Delete photo?"
        description="This photo will be permanently removed from the job record. This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) handleDelete(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
      />

      {canAdd !== "none" ? (
      <form
        ref={formRef}
        action={(formData) => {
          startTransition(async () => {
            formData.append("jobId", jobId);
            formData.set("visibility", clientVisible ? "CLIENT" : "INTERNAL");
            // Made small on the phone first, as the public repair form does:
            // a full-size iPhone photo was converted on care's small server,
            // which could stall every other page while it ran (owner,
            // 2026-12-20). A photo this browser cannot read goes as it is.
            const chosen = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
            formData.delete("files");
            for (const file of chosen) formData.append("files", await shrinkPhoto(file));
            const res = await fetch("/api/upload", { method: "POST", body: formData });
            if (!res.ok) {
              // Show the server's reason ("Only JPG, PNG or WebP…", "5 MB or
              // smaller", storage/config errors) — a bare "Upload failed" hides
              // exactly the detail needed to fix the upload.
              const reason = await res
                .json()
                .then((d: { error?: string }) => d?.error)
                .catch(() => null);
              toast.error(reason || "Upload failed");
              return;
            }
            toast.success("Uploaded");
            formRef.current?.reset();
            router.refresh();
          });
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <select name="label" aria-label="When it was taken" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 text-sm outline-none">
          <option value="before">Before</option>
          {canAdd === "any" ? (
            <>
              <option value="during">During</option>
              <option value="after">After</option>
              <option value="other">Other</option>
            </>
          ) : null}
        </select>
        <input name="files" type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif" multiple required aria-label="Choose photos" className={FILE_INPUT_CLASS} />
        {canManageVisibility ? (
          <label className="flex items-center gap-1.5 text-sm text-[var(--ink-muted)]">
            <input
              type="checkbox"
              checked={clientVisible}
              onChange={(e) => setClientVisible(e.target.checked)}
              className="h-3.5 w-3.5 accent-[var(--accent)]"
            />
            Visible to client
          </label>
        ) : null}
        <button disabled={isPending} className="btn-premium-secondary rounded-lg px-3 py-2 text-sm disabled:opacity-60">
          {isPending ? "Uploading…" : "Upload"}
        </button>
      </form>
      ) : null}

      {photos.length === 0 ? <p className="text-sm text-[var(--ink-muted)]">No photos yet.</p> : null}

      <div className="grid gap-3 md:grid-cols-3">
        {photos.map((photo) => {
          const isClient = photo.visibility === "CLIENT";
          return (
            <div key={photo.id} className="rounded-xl bg-[var(--panel-strong)] p-2">
              <Image src={`/api/photos/${photo.id}`} alt={photo.label ?? "job photo"} width={320} height={160} unoptimized className="h-40 w-full rounded object-cover" />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--ink-muted)]">{photo.label ?? "-"}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[0.65625rem] font-bold ${isClient ? "bg-emerald-500/15 text-emerald-600" : "bg-[var(--panel)] text-[var(--ink-muted)]"}`}>
                  {isClient ? "Client" : "Internal"}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                {canManageVisibility ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => toggleVisibility(photo.id, isClient ? "INTERNAL" : "CLIENT")}
                    className="text-xs font-semibold text-[var(--accent)] hover:underline disabled:opacity-50"
                  >
                    {isClient ? "Hide from client" : "Show to client"}
                  </button>
                ) : <span />}
                {canDelete ? (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => setConfirmDeleteId(photo.id)}
                    className="text-xs text-red-600 hover:text-red-800 transition-colors disabled:opacity-50"
                  >
                    Delete
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
