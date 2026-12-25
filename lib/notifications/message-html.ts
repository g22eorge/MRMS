/**
 * The designed version of an email whose words were written as plain text:
 * status updates, invoices, reminders, campaigns. A plain text email prints
 * every web address in full; here a link to our own site is a button or the
 * words before it, and any other link shows only the name of the site it
 * opens (owner, 2026-12-25).
 *
 * The words before a link are used only for our own sites. Some of this text is typed
 * by clients, and "Pay here: https://elsewhere.example" must not become a
 * button that hides where it goes.
 *
 * Pure: the caller names the sites that are ours.
 */
const LINK = /https?:\/\/[^\s<>"']+/g;
const TRAILING = /[.,;:!?)\]]+$/;
const LONGEST_LABEL = 48;

const WRAP =
  "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;max-width:560px;margin:0 auto;padding:20px 16px;overflow-wrap:anywhere";
const BUTTON =
  "display:inline-block;background-color:#111827;color:#ffffff;font-size:14px;font-weight:700;padding:11px 18px;border-radius:10px;text-decoration:none";
const SMALL = "font-size:12px;color:#6b7280";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function urlOf(link: string): URL | null {
  try {
    return new URL(link);
  } catch {
    return null;
  }
}

/** The number a WhatsApp link opens, or null when it is not one. */
function whatsAppNumber(url: URL): string | null {
  const host = url.hostname.replace(/^www\./, "");
  const number = host === "wa.me" ? url.pathname.slice(1) : host === "api.whatsapp.com" ? (url.searchParams.get("phone") ?? "") : "";
  const digits = number.replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 15 ? digits : null;
}

/** What to call a link in a few words: the WhatsApp number it opens, else its site. */
export function shortLinkName(link: string): string {
  const url = urlOf(link);
  if (!url) return link;
  const number = whatsAppNumber(url);
  return number ? `WhatsApp +${number}` : url.hostname.replace(/^www\./, "");
}

/** Plain text with each web address cut to the name of its site. For words nobody needs to press. */
export function withShortAddresses(text: string): string {
  return text.replace(LINK, (match) => shortLinkName(match.replace(TRAILING, "")) + (TRAILING.exec(match)?.[0] ?? ""));
}

/**
 * The plain text version still has to print its links. A WhatsApp link with
 * the message ready is the longest there is, so there it opens the chat only.
 */
export function plainTextVersion(text: string): string {
  return text.replace(LINK, (match) => {
    const url = urlOf(match.replace(TRAILING, ""));
    const number = url && url.search ? whatsAppNumber(url) : null;
    return number ? `https://wa.me/${number}${TRAILING.exec(match)?.[0] ?? ""}` : match;
  });
}

const anchor = (href: string, words: string, style = "color:#1d4ed8;font-weight:600") =>
  `<a href="${escapeHtml(href)}" style="${style}">${escapeHtml(words)}</a>`;

/** Escaped text, with each link in it shown as the name of the site it opens. */
function inline(text: string): string {
  let html = "";
  let from = 0;
  for (const match of text.matchAll(LINK)) {
    const link = match[0].replace(TRAILING, "");
    html += escapeHtml(text.slice(from, match.index)) + anchor(link, shortLinkName(link));
    from = match.index + link.length;
  }
  return html + escapeHtml(text.slice(from));
}

/** A line that ends in one link to our own site: the words before it, and the link. */
function ownLinkLine(line: string, ourHosts: ReadonlySet<string>): { words: string; link: string } | null {
  const links = [...line.matchAll(LINK)];
  if (links.length !== 1) return null;
  const link = links[0][0].replace(TRAILING, "");
  const after = line.slice(links[0].index + link.length).replace(TRAILING, "").trim();
  const url = urlOf(link);
  if (after || !url || !ourHosts.has(url.host)) return null;
  return { words: line.slice(0, links[0].index).trim().replace(/[:\-\s]+$/, ""), link };
}

/** "How did we do? Rate your repair" is a sentence to read and a name for the button. */
function introAndLabel(words: string): { intro: string; label: string } {
  const cut = Math.max(words.lastIndexOf(". "), words.lastIndexOf("? "), words.lastIndexOf("! "));
  const intro = cut < 0 ? "" : words.slice(0, cut + 1);
  const label = cut < 0 ? words : words.slice(cut + 2).trim();
  if (label && label.length <= LONGEST_LABEL) return { intro, label };
  return { intro: words, label: "Open the page" };
}

/** Joins "View it here:" to the address when a template puts that on the next line. */
function joinedLines(paragraph: string): string[] {
  const lines: string[] = [];
  for (const line of paragraph.split("\n")) {
    const previous = lines[lines.length - 1];
    if (previous?.trimEnd().endsWith(":") && /^\s*https?:\/\/\S+\s*$/.test(line)) lines[lines.length - 1] = `${previous.trimEnd()} ${line.trim()}`;
    else lines.push(line);
  }
  return lines;
}

/** The whole email as HTML. The first link to our own site is the button; later ones are links. */
export function messageHtml(text: string, ourHosts: Iterable<string>): string {
  const hosts = new Set(ourHosts);
  const blocks: string[] = [];
  let hasButton = false;

  for (const paragraph of text.replace(/\r\n?/g, "\n").trim().split(/\n[ \t]*\n+/)) {
    let plain: string[] = [];
    const flush = () => {
      if (plain.length > 0) blocks.push(`<p style="margin:0 0 16px">${plain.join("<br>")}</p>`);
      plain = [];
    };
    for (const line of joinedLines(paragraph)) {
      if (line.trim() === "\u2014") {
        flush();
        blocks.push(`<hr style="border:0;border-top:1px solid #e5e7eb;margin:24px 0 12px">`);
        continue;
      }
      const own = ownLinkLine(line, hosts);
      if (!own) {
        const indent = /^ +/.exec(line)?.[0].length ?? 0;
        plain.push("&nbsp;".repeat(indent) + inline(line.trim()));
        continue;
      }
      const { intro, label } = introAndLabel(own.words);
      if (new URL(own.link).pathname.startsWith("/unsubscribe/")) {
        flush();
        blocks.push(`<p style="margin:0;${SMALL}">${anchor(own.link, label, `${SMALL};text-decoration:underline`)}</p>`);
        continue;
      }
      if (!hasButton) {
        if (intro) plain.push(escapeHtml(intro));
        flush();
        blocks.push(`<p style="margin:0 0 20px">${anchor(own.link, label, BUTTON)}</p>`);
        hasButton = true;
        continue;
      }
      plain.push(`${intro ? `${escapeHtml(intro)} ` : ""}${anchor(own.link, label)}`);
    }
    flush();
  }

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div style="${WRAP}">${blocks.join("")}</div></body></html>`;
}
