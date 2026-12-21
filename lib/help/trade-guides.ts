/**
 * The help guides in a trade's own words (lib/trades/screen-words): a garage
 * reads "Book in a job" and "vehicle", not "Book in a repair" and "device".
 * Repair's guides are returned untouched. Pure.
 */
import type { Guide } from "./guides";
import type { ScreenWords } from "@/lib/trades/screen-words";

const an = (word: string) => (/^[aeiou]/i.test(word) ? "an" : "a");

/** One line of a guide in the trade's words. */
export function inTradeWords(text: string, sw: ScreenWords): string {
  if (!sw.staged) return text;
  const swaps: [RegExp, string][] = [
    [/\bRepairs\b/g, "Jobs"], [/\brepairs\b/g, "jobs"], [/\bRepair\b/g, "Job"], [/\brepair\b/g, "job"],
    [/\bDevices\b/g, sw.Items], [/\bdevices\b/g, sw.items], [/\bDevice\b/g, sw.Item], [/\bdevice\b/g, sw.item],
    [/\bTechnicians\b/g, sw.Workers], [/\btechnicians\b/g, sw.workers], [/\bTechnician\b/g, sw.Worker], [/\btechnician\b/g, sw.worker],
  ];
  let out = text;
  for (const [pattern, word] of swaps) out = out.replace(pattern, word);
  // "a item" reads "an item" once the noun changed under its article.
  return out.replace(/\b([Aa])n? (\w+)/g, (whole, a: string, next: string) => {
    const swapped = [sw.item, sw.Item, sw.worker, sw.Worker, "job", "Job"].includes(next);
    if (!swapped) return whole;
    const article = an(next);
    return `${a === "A" ? article.charAt(0).toUpperCase() + article.slice(1) : article} ${next}`;
  });
}

const BOOK_IN = (sw: ScreenWords): Partial<Guide> => ({
  title: "Book in a job",
  summary: `Opens a new job for a client, with the questions your trade asks.`,
  steps: [
    "Open Jobs and choose New job, or tap New job on the dashboard.",
    "Client: search under Find a client, or type the new client's name and phone number.",
    `Details: answer your trade's questions about the ${sw.item} and the work.`,
    "Request: write what the client asked for, in their words.",
    "Review: check the details, then create the job. It starts at your first stage.",
  ],
});

const JOB_STAGE = (sw: ScreenWords): Partial<Guide> => ({
  summary: "The stage tells everyone, including the client, where the job has reached.",
  steps: [
    "Open the job from the Jobs list.",
    "On the Work tab, write down the work done so far.",
    "Press the main button at the top of the job to move it to its next stage.",
    `At your last stage, hand the ${sw.item} over or mark the job done.`,
  ],
});

/** Every guide in the trade's words; the booking and stage guides rewritten for it. */
export function guidesInTradeWords(guides: Guide[], sw: ScreenWords): Guide[] {
  if (!sw.staged) return guides;
  return guides.map((guide) => {
    const own = guide.id === "book-in-repair" ? BOOK_IN(sw) : guide.id === "job-status" ? JOB_STAGE(sw) : {};
    const g = { ...guide, ...own };
    return {
      ...g,
      title: inTradeWords(g.title, sw),
      summary: inTradeWords(g.summary, sw),
      steps: g.steps.map((step) => inTradeWords(step, sw)),
      note: g.note ? inTradeWords(g.note, sw) : g.note,
      link: g.link ? { ...g.link, label: inTradeWords(g.link.label, sw) } : g.link,
    };
  });
}
