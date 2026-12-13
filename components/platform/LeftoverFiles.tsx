import { deleteLeftoverFilesAction } from "@/app/(platform)/platform/actions";
import { ConfirmForm } from "@/components/platform/ConfirmForm";
import { Fact } from "@/components/platform/Panel";
import { photoStorageConfigured } from "@/lib/blob-storage";
import { formatEATMediumDate } from "@/lib/date-eat";
import { findLeftoverFiles, LEFTOVER_BATCH, onLiveSite } from "@/lib/platform/leftover-files";

const note = "text-[0.8125rem] text-[var(--ink-muted)]";
const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

/** What storage holds that nothing uses, and the button that deletes it. */
export async function LeftoverFiles() {
  if (!photoStorageConfigured()) return <p className={note}>File storage is not connected.</p>;
  if (!onLiveSite()) return <p className={note}>Works only on the live site.</p>;
  const found = await findLeftoverFiles().catch((error) => {
    console.error("[platform] leftover files could not be listed:", error);
    return null;
  });
  if (!found) return <p role="alert" className="text-[0.8125rem] font-semibold text-red-600 dark:text-red-400">The files could not be checked. Try again.</p>;

  const { files, bytes, inUse, skipped, notOurs } = found;
  const count = Math.min(files.length, LEFTOVER_BATCH);
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Fact label="Leftover">{files.length === 0 ? "None" : `${files.length}, ${megabytes(bytes)}`}</Fact>
        <Fact label="In use">{inUse}</Fact>
        <Fact label="New or not recognised, kept">{skipped}</Fact>
        {files.length > 0 ? <Fact label="Uploaded">{formatEATMediumDate(files[0].uploadedAt)} to {formatEATMediumDate(files[files.length - 1].uploadedAt)}</Fact> : null}
      </dl>
      {notOurs.length > 0 ? <p className={note}>{notOurs.join(" and ")}: its files do not fit the records here, so none of its files are offered.</p> : null}
      {files.length > 0 ? (
        <ConfirmForm
          action={deleteLeftoverFilesAction}
          fields={{ count: String(files.length) }}
          label={count < files.length ? `Delete the oldest ${count}` : `Delete ${count}`}
          confirm={{
            title: `Delete ${count} leftover ${count === 1 ? "file" : "files"}?`,
            description: "They cannot be brought back. Do not do this soon after restoring a backup: photos added since that backup would be deleted.",
            confirmLabel: "Delete permanently",
          }}
        />
      ) : null}
    </>
  );
}
