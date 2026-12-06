import { parseCsv } from "@/lib/import/csv";

const MAX_BYTES = 1_000_000;
const MAX_ROWS = 2000;

/** The rows of an uploaded spreadsheet, or what is wrong with the file. */
export async function readCsvUpload(formData: FormData): Promise<{ rows: string[][] } | { error: string }> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file first." };
  if (file.size > MAX_BYTES) return { error: "That file is over 1 MB. Split it and import in parts." };
  const name = file.name.toLowerCase();
  if (!name.endsWith(".csv") && file.type !== "text/csv") {
    return { error: "Save the spreadsheet as CSV and upload that." };
  }
  const rows = parseCsv(await file.text());
  if (rows.length < 2) return { error: "The file needs a header row and at least one line." };
  if (rows.length - 1 > MAX_ROWS) return { error: `That is ${rows.length - 1} lines. Import up to ${MAX_ROWS} at a time.` };
  return { rows };
}
