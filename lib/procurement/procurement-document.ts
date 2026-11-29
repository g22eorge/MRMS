import { formatEATDocDate } from "@/lib/date-eat";
import { amountInWords } from "@/lib/amount-in-words";

/**
 * The printed layout every procurement document shares.
 *
 * Built from Eagle Info's Local Purchase Order form: letterhead with the
 * document's headline figure, two panels of details, the lines, amount in
 * words with totals, notes and terms, and signature boxes. The LPO, the goods
 * received note, the supplier bill and the purchase request all render through
 * this, so they read as one set rather than an LPO and three exports.
 *
 * A field with no value prints a line to write on, as a paper form does,
 * rather than a dash or an invented value.
 */

export type ProcurementCompany = {
  name: string;
  addressLines: string[];
  phone: string;
  email: string;
  taxId: string;
  logoDataUri?: string;
};

export type ProcurementField = [label: string, value: string | null | undefined];

export type ProcurementDoc = {
  company: ProcurementCompany;
  /** "LOCAL PURCHASE ORDER" */
  title: string;
  number: string;
  /** Printed in an amber band, for a document that is not final. */
  banner?: string | null;
  headline: { label: string; value: string };
  panels: [{ heading: string; fields: ProcurementField[] }, { heading: string; fields: ProcurementField[] }];
  intro?: string | null;
  currency: string;
  lines: Array<{ description: string; quantity: number; rate: number | null; amount: number }>;
  /** A TAX column, shown "-" where tax is not recorded per line. */
  taxColumn?: boolean;
  /** Rows to pad a short document to, for handwritten additions. */
  minRows?: number;
  /** Labels for the quantity and rate columns. */
  quantityLabel?: string;
  rateLabel?: string;
  totals: Array<{ label: string; value: string; grand?: boolean }>;
  /** Spelled-out figure for the amount in words; omitted when null. */
  wordsAmount?: number | null;
  notes?: string | null;
  /** Fields printed under the notes, each a line to write on when empty. */
  noteFields?: ProcurementField[];
  terms?: string[];
  signatures: string[];
  /** Heading above the signature boxes. */
  signaturesHeading?: string;
  footerLabel: string;
};

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function amount(value: number): string {
  return value.toLocaleString("en-UG", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function docDate(value: Date | null | undefined): string {
  return value ? formatEATDocDate(value) : "";
}

/** A value, or a line to write on when there is none. */
export function field(label: string, value: string | null | undefined): string {
  const text = value?.trim();
  return `<div class="field"><span class="k">${esc(label)}:</span> ${text ? `<span class="v">${esc(text)}</span>` : `<span class="blank"></span>`}</div>`;
}

export function renderProcurementHtml(doc: ProcurementDoc): string {
  const tax = doc.taxColumn === true;
  const cols = tax ? 6 : 5;
  const padding = Math.max(0, (doc.minRows ?? 0) - doc.lines.length);
  const rows = [
    ...doc.lines.map((line, i) => `
        <tr>
          <td class="n">${i + 1}</td>
          <td>${esc(line.description)}</td>
          <td class="r">${line.quantity}</td>
          <td class="r">${line.rate == null ? `<span class="muted">-</span>` : amount(line.rate)}</td>${tax ? `
          <td class="r muted">-</td>` : ""}
          <td class="r">${amount(line.amount)}</td>
        </tr>`),
    ...Array.from({ length: padding }, (_, i) => `
        <tr class="empty"><td class="n">${doc.lines.length + i + 1}</td>${"<td></td>".repeat(cols - 1)}</tr>`),
  ].join("");
  const company = doc.company;
  const panel = (p: { heading: string; fields: ProcurementField[] }) =>
    `<div>
        <h2>${esc(p.heading)}</h2>
        ${p.fields.map(([label, value]) => field(label, value)).join("\n        ")}
      </div>`;
  const hasSub = Boolean(doc.notes?.trim() || doc.noteFields?.length || doc.terms?.length);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(doc.title.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()))} ${esc(doc.number)}</title>
  <style>
    :root { color-scheme: light; --ink:#1f2937; --muted:#6b7280; --line:#e5e7eb; --navy:#24344d; --panel:#f5f7fa; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #e9ebee; color: var(--ink); font: 12px/1.45 Helvetica, Arial, sans-serif; }
    .toolbar { max-width: 210mm; margin: 16px auto 0; display: flex; justify-content: flex-end; gap: 8px; padding: 0 8px; }
    .toolbar button { border: 1px solid var(--navy); background: var(--navy); color: #fff; border-radius: 8px; padding: 9px 14px; font-weight: 700; font-size: 13px; cursor: pointer; }
    .toolbar .ghost { background: #fff; color: var(--navy); }
    .sheet { width: 100%; max-width: 210mm; min-height: 297mm; margin: 12px auto 24px; background: #fff; padding: 14mm 12mm 10mm; box-shadow: 0 18px 60px rgba(0,0,0,.12); display: flex; flex-direction: column; }
    .banner { margin: -4mm 0 6mm; padding: 6px 10px; border: 1px solid #f59e0b; background: #fffbeb; color: #92400e; font-weight: 700; text-align: center; border-radius: 4px; }
    header { display: flex; justify-content: space-between; gap: 16px; padding-bottom: 10px; border-bottom: 1px solid #d1d5db; }
    .from { display: flex; gap: 12px; align-items: flex-start; }
    .from { min-width: 0; }
    /* Any logo shape: a round mark or a wide wordmark both sit in this box. */
    .from img { width: auto; height: auto; max-height: 40px; max-width: 150px; object-fit: contain; flex-shrink: 0; }
    .from .name { font-weight: 700; color: var(--ink); }
    .from div { color: var(--muted); }
    .from b { color: var(--ink); }
    .title { text-align: right; flex-shrink: 0; white-space: nowrap; }
    .title h1 { margin: 0; font-size: 13px; letter-spacing: .02em; }
    .title .no { font-weight: 700; }
    .title .ov { margin-top: 12px; font-size: 9px; font-weight: 700; color: var(--muted); letter-spacing: .06em; }
    .title .ovv { font-size: 20px; font-weight: 800; white-space: nowrap; }
    .panels { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; background: var(--panel); padding: 10px 10px 12px; margin-top: 14px; }
    .panels h2, .sub h2 { margin: 0 0 2px; font-size: 10px; letter-spacing: .04em; color: var(--muted); }
    .field { color: var(--muted); display: flex; gap: 4px; align-items: flex-end; }
    .field .v { color: var(--ink); font-weight: 600; }
    .blank { flex: 1; border-bottom: 1px solid #9ca3af; min-width: 60px; height: 1em; margin-bottom: 2px; }
    .intro { margin: 12px 2px 4px; color: var(--muted); }
    .gap { height: 12px; }
    table { width: 100%; border-collapse: collapse; }
    thead th { font-size: 10px; text-align: left; padding: 10px 6px; border-bottom: 2px solid var(--navy); }
    tbody td { padding: 10px 6px; border-bottom: 1px solid var(--line); vertical-align: top; }
    tbody tr.empty td { height: 30px; }
    .n { width: 28px; }
    .r { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    th.r { text-align: right; }
    .muted { color: var(--muted); }
    .money { display: grid; grid-template-columns: 1fr 300px; gap: 24px; margin-top: 10px; align-items: start; }
    .words .k { font-weight: 700; font-size: 10px; }
    .totals div { display: flex; justify-content: space-between; padding: 6px 8px; border-bottom: 1px solid var(--line); }
    .totals .grand { background: var(--panel); font-weight: 800; border-bottom: 2px solid var(--navy); }
    .sub { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 14px; padding-top: 10px; border-top: 1px solid #d1d5db; }
    .sub p { margin: 0; white-space: pre-wrap; }
    .sub ol { margin: 0; padding-left: 16px; }
    .sign h2 { margin: 16px 0 6px; font-size: 10px; letter-spacing: .04em; color: var(--muted); }
    .sign .grid { display: grid; grid-template-columns: repeat(var(--boxes, 3), 1fr); border: 1px solid #d1d5db; }
    .sign .grid > div { border-right: 1px solid #d1d5db; }
    .sign .grid > div:last-child { border-right: 0; }
    .sign .head { background: var(--navy); color: #fff; font-size: 10px; font-weight: 700; letter-spacing: .04em; padding: 6px 8px; }
    .sign .body { padding: 8px 8px 14px; }
    .sign .field { margin-top: 2px; }
    footer { margin-top: auto; padding-top: 10px; border-top: 1px solid var(--line); text-align: center; color: var(--muted); font-size: 10px; }
    @media (max-width: 640px) {
      .sheet { padding: 16px 12px; min-height: 0; }
      header, .panels, .money, .sub { display: block; }
      .title { text-align: left; margin-top: 12px; }
      .panels > div + div, .sub > div + div { margin-top: 12px; }
      .sign .grid { grid-template-columns: 1fr; }
      .sign .grid > div { border-right: 0; border-bottom: 1px solid #d1d5db; }
      table { font-size: 11px; }
    }
    /* Keep each block whole: a long order moves the totals, terms or
       signatures to the next page rather than cutting them in half. */
    .money, .sub, .sign, tbody tr { break-inside: avoid; }
    thead { display: table-header-group; }
    @page { size: A4; margin: 12mm 12mm 10mm; }
    @media print {
      body { background: #fff; }
      .toolbar { display: none; }
      .sheet { margin: 0; padding: 0; box-shadow: none; max-width: none; min-height: calc(297mm - 22mm); }
      thead th, .sign .head, .grand, .panels { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="toolbar"><button class="ghost" onclick="history.back()">Back</button><button onclick="window.print()">Print / Save PDF</button></div>
  <main class="sheet">
    ${doc.banner ? `<div class="banner">${esc(doc.banner)}</div>` : ""}
    <header>
      <div class="from">
        ${company.logoDataUri ? `<img src="${esc(company.logoDataUri)}" alt="" />` : ""}
        <div>
          <div class="name">${esc(company.name)}</div>
          ${company.addressLines.filter(Boolean).length ? `<div>${esc(company.addressLines.filter(Boolean).join(", "))}</div>` : ""}
          ${company.phone ? `<div><b>PHONE:</b> ${esc(company.phone)}</div>` : ""}
          ${company.email ? `<div><b>EMAIL:</b> ${esc(company.email)}</div>` : ""}
          ${company.taxId ? `<div><b>TIN:</b> ${esc(company.taxId)}</div>` : ""}
        </div>
      </div>
      <div class="title">
        <h1>${esc(doc.title)}</h1>
        <div class="no">#${esc(doc.number)}</div>
        <div class="ov">${esc(doc.headline.label)}</div>
        <div class="ovv">${esc(doc.headline.value)}</div>
      </div>
    </header>

    <section class="panels">
      ${panel(doc.panels[0])}
      ${panel(doc.panels[1])}
    </section>

    ${doc.intro ? `<p class="intro">${esc(doc.intro)}</p>` : `<div class="gap"></div>`}

    <table>
      <thead><tr><th class="n">#</th><th>ITEM &amp; DESCRIPTION</th><th class="r">${esc(doc.quantityLabel ?? "QTY")}</th><th class="r">${esc(doc.rateLabel ?? "RATE")}</th>${tax ? `<th class="r">TAX</th>` : ""}<th class="r">AMOUNT</th></tr></thead>
      <tbody>${rows}
      </tbody>
    </table>

    <section class="money">
      <div class="words">
        ${doc.wordsAmount != null ? `<div class="k">AMOUNT IN WORDS</div>
        <div>${esc(amountInWords(doc.wordsAmount, doc.currency))}</div>` : ""}
      </div>
      <div class="totals">
        ${doc.totals.map((t) => `<div${t.grand ? ` class="grand"` : ""}><span>${esc(t.label)}</span><span class="r${t.value === "-" ? " muted" : ""}">${esc(t.value)}</span></div>`).join("\n        ")}
      </div>
    </section>

    ${hasSub ? `<section class="sub">
      <div>
        <h2>NOTES</h2>
        ${doc.notes?.trim() ? `<p>${esc(doc.notes.trim())}</p>` : ""}
        ${(doc.noteFields ?? []).map(([label, value]) => field(label, value)).join("\n        ")}
      </div>
      <div>
        ${doc.terms?.length ? `<h2>TERMS &amp; CONDITIONS</h2>
        <ol>
          ${doc.terms.map((t) => `<li>${esc(t)}</li>`).join("\n          ")}
        </ol>` : ""}
      </div>
    </section>` : ""}

    <section class="sign">
      <h2>${esc(doc.signaturesHeading ?? "AUTHORISATION")}</h2>
      <div class="grid" style="--boxes:${doc.signatures.length}">
        ${doc.signatures.map((head) => `
        <div><div class="head">${esc(head)}</div><div class="body">${field("Name", null)}${field("Signature", null)}${field("Date", null)}</div></div>`).join("")}
      </div>
    </section>

    <footer>${esc(company.name)} · ${esc(doc.footerLabel)}</footer>
  </main>
</body>
</html>`;
}
