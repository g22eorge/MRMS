import type { BusinessDetail } from "@/lib/ai/business-detail";
import { pctChange, type BusinessDataPack } from "@/lib/ai/business-metrics";

/**
 * The answer AI Insights gives from the business's own figures when the
 * assistant cannot answer. It is read by a shop owner, so it is written in
 * the words they use: no stored codes, no talk of how the assistant works.
 */
export type FallbackData = {
  currency: string;
  repairs: Pick<BusinessDataPack["repairs"], "overdueJobs" | "staleJobs" | "awaitingApproval" | "waitingForParts">;
  inventory: {
    lowStockParts: number;
    topLowStockParts: Array<{ name: string; qtyOnHand: number; reorderLevel: number }>;
  };
  finance: Pick<
    BusinessDataPack["finance"],
    | "overdueInvoices"
    | "overdueInvoicesTotal"
    | "receivables"
    | "overdueSupplierBills"
    | "payables"
    | "cashReceived"
    | "cashReceivedPrevToDate"
    | "cashMarginSignal"
    | "externalRepairCost"
  >;
  today: Pick<BusinessDataPack["today"], "collected" | "collectedYesterday" | "spent">;
  sales: Pick<BusinessDataPack["sales"], "openLeads" | "pipelineValue" | "targetProgressPct">;
};

function money(value: number, currency: string) {
  return `${currency} ${Math.round(value).toLocaleString()}`;
}

/** "3 jobs", "1 job". */
function count(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function isAre(n: number) {
  return n === 1 ? "is" : "are";
}

function hasHave(n: number) {
  return n === 1 ? "has" : "have";
}

function watchList(data: FallbackData) {
  const { repairs, inventory, finance, sales, currency } = data;
  const drop = pctChange(finance.cashReceived, finance.cashReceivedPrevToDate);
  return [
    repairs.overdueJobs > 0
      ? `${count(repairs.overdueJobs, "open job")} ${isAre(repairs.overdueJobs)} overdue. The client is waiting and you have not been paid.`
      : null,
    repairs.staleJobs > 0
      ? `${count(repairs.staleJobs, "open job")} ${hasHave(repairs.staleJobs)} had no update for 3 days or more.`
      : null,
    repairs.awaitingApproval > 0
      ? `${count(repairs.awaitingApproval, "job")} ${isAre(repairs.awaitingApproval)} waiting for the client to say yes or no.`
      : null,
    repairs.waitingForParts > 0
      ? `${count(repairs.waitingForParts, "job")} ${isAre(repairs.waitingForParts)} waiting for parts.`
      : null,
    inventory.lowStockParts > 0
      ? `${count(inventory.lowStockParts, "item")} ${isAre(inventory.lowStockParts)} running low. Running out can hold up repairs and sales.`
      : null,
    finance.overdueInvoices > 0
      ? `${count(finance.overdueInvoices, "invoice")} ${isAre(finance.overdueInvoices)} past the due date, worth ${money(finance.overdueInvoicesTotal, currency)}.`
      : null,
    finance.overdueSupplierBills > 0
      ? `${count(finance.overdueSupplierBills, "supplier bill")} ${isAre(finance.overdueSupplierBills)} past the due date. You owe suppliers ${money(finance.payables, currency)} in all.`
      : null,
    finance.cashReceivedPrevToDate > 0 && drop <= -5
      ? `Money received this month is down ${Math.abs(drop).toFixed(0)}% on the same days last month.`
      : null,
    finance.cashMarginSignal < 0
      ? `More money has gone out than come in this month, by ${money(Math.abs(finance.cashMarginSignal), currency)}.`
      : null,
    sales.targetProgressPct !== null && sales.targetProgressPct < 80
      ? `Sales are at ${sales.targetProgressPct.toFixed(1)}% of this month's target.`
      : null,
  ].filter((item): item is string => Boolean(item));
}

function nextSteps(data: FallbackData) {
  const { repairs, inventory, finance, sales } = data;
  const steps = [
    repairs.overdueJobs > 0 || repairs.staleJobs > 0
      ? "Go through the old and quiet jobs today. For each one, name who is on it, what is holding it up and what happens next, and tell the client."
      : null,
    repairs.awaitingApproval > 0
      ? "Call the clients who have not answered and record their yes or no on the job."
      : null,
    repairs.waitingForParts > 0 || inventory.lowStockParts > 0
      ? "Open Stock alerts and order the items that jobs are waiting for."
      : null,
    finance.overdueInvoices > 0
      ? "Chase the oldest and largest unpaid invoices first. Send a reminder, and give a receipt as soon as each is paid."
      : null,
    finance.cashMarginSignal < 0
      ? "Hold back any spending that can wait until more money has come in. Look at what outside technicians are costing."
      : null,
    sales.openLeads > 0
      ? "Follow up the leads worth the most today, starting with the ones closest to buying."
      : null,
    sales.targetProgressPct !== null && sales.targetProgressPct < 80
      ? "Follow up quotations that have had no answer, or send a campaign this week, to close the gap to the sales target."
      : null,
    finance.overdueSupplierBills > 0
      ? "Ask suppliers for more time where money is tight, but pay first the ones whose parts your repairs depend on."
      : null,
  ].filter((item): item is string => Boolean(item));

  return steps.length
    ? steps
    : ["Nothing stands out today. Keep an eye on jobs moving, money coming in, low stock and spending."];
}

/** Asked about what the business owes, not what it is owed. */
const OWED_BY_US = /\b(suppliers?|bills?|payables?)\b|\b(do|must|should) (i|we) (still )?owe\b|\b(i|we) owe\b/;

/** The part of the answer that speaks to what was asked about. */
function aboutTheQuestion(question: string, data: FallbackData): string[] {
  const focus = question.toLowerCase();
  const { repairs, inventory, finance, sales, today, currency } = data;

  // "What stock was received today?" is not about money.
  if (/\btoday\b/.test(focus) && /\b(collect(ed)?|spen[dt]|takings|money)\b/.test(focus)) {
    return [
      "Today so far:",
      `You have collected ${money(today.collected, currency)} today and spent ${money(today.spent, currency)}. Yesterday you collected ${money(today.collectedYesterday, currency)}.`,
    ];
  }

  // Which way the debt runs: "do I owe", suppliers and bills are the other way.
  if (OWED_BY_US.test(focus)) {
    if (finance.payables <= 0) return ["You do not owe anyone anything right now."];
    return [
      "Money you owe:",
      `You owe ${money(finance.payables, currency)} in all.${finance.overdueSupplierBills > 0 ? ` ${count(finance.overdueSupplierBills, "supplier bill")} ${isAre(finance.overdueSupplierBills)} past the due date.` : ""}`,
    ];
  }

  if (/\b(owe|owed|owes|owing|unpaid|invoices?)\b/.test(focus)) {
    if (finance.receivables <= 0) return ["Nobody owes you anything right now."];
    return [
      "Money owed to you:",
      finance.overdueInvoices > 0
        ? `Clients owe you ${money(finance.receivables, currency)} in all. ${money(finance.overdueInvoicesTotal, currency)} of that is past the due date, on ${count(finance.overdueInvoices, "invoice")}. Invoices lists them, oldest first.`
        : `Clients owe you ${money(finance.receivables, currency)} in all. None of it is past the due date.`,
    ];
  }

  if (focus.includes("inventory") || focus.includes("stock") || focus.includes("part")) {
    if (inventory.lowStockParts === 0) return ["Stock is fine. Nothing is running low."];
    const top = inventory.topLowStockParts
      .map((p) => `${p.name} (${p.qtyOnHand} left, reorder at ${p.reorderLevel})`)
      .join("; ");
    return [
      "Stock running low:",
      `${count(inventory.lowStockParts, "item")} ${isAre(inventory.lowStockParts)} running low${
        repairs.waitingForParts > 0
          ? `, and ${count(repairs.waitingForParts, "job")} ${isAre(repairs.waitingForParts)} already waiting for parts. Check whether these are the same items`
          : ""
      }.${top ? ` Lowest first: ${top}.` : ""}`,
    ];
  }

  if (focus.includes("repair") || focus.includes("job") || focus.includes("technician")) {
    const held = [
      repairs.overdueJobs > 0 ? `${repairs.overdueJobs} overdue` : null,
      repairs.staleJobs > 0 ? `${repairs.staleJobs} with no update for 3 days or more` : null,
      repairs.awaitingApproval > 0 ? `${repairs.awaitingApproval} waiting for the client's answer` : null,
      repairs.waitingForParts > 0 ? `${repairs.waitingForParts} waiting for parts` : null,
    ].filter(Boolean);
    if (held.length === 0) return ["Repairs are moving. No job is old or has gone quiet."];
    return ["Jobs held up:", `Open jobs that are not moving: ${held.join(", ")}. Each one needs a person on it and a next step today.`];
  }

  if (focus.includes("cash") || focus.includes("finance") || focus.includes("profit") || focus.includes("expense")) {
    if (finance.cashMarginSignal < 0) {
      return [
        "More going out than coming in:",
        `Outside technicians (${money(finance.externalRepairCost, currency)}), expenses and supplier payments add up to more than the money received this month. Collect what is owed and hold back spending.`,
      ];
    }
    if (finance.overdueInvoices > 0) {
      return [
        "Money owed to you:",
        `${count(finance.overdueInvoices, "invoice")} ${isAre(finance.overdueInvoices)} past the due date. Until they are paid you have less money to work with, even in a good month.`,
      ];
    }
    return ["Money looks normal this month."];
  }

  if (focus.includes("sale") || focus.includes("lead") || focus.includes("target")) {
    if (sales.targetProgressPct !== null && sales.targetProgressPct < 80) {
      return [
        "Behind the sales target:",
        `Sales are at ${sales.targetProgressPct.toFixed(1)}% of this month's target. You have ${count(sales.openLeads, "open lead")} worth about ${money(sales.pipelineValue, currency)}. Turning those into sales this week closes the gap.`,
      ];
    }
    if (sales.openLeads > 0) {
      return [
        `You have ${count(sales.openLeads, "open lead")} worth about ${money(sales.pipelineValue, currency)}. Follow up the ones closest to buying today.`,
      ];
    }
    return ["There are no open leads. Add new enquiries under Leads so they can be followed up."];
  }

  return [];
}

/** Five records at most: the reader wants the worst ones, not the register. */
function namedRecords(question: string, data: FallbackData, details: BusinessDetail): string[] {
  const focus = question.toLowerCase();
  const broad = /\b(focus|attention|priorit\w*|do today|happening|business)\b/.test(focus);
  const lines: string[] = [];
  if (details.heldUpJobs.length > 0 && (broad || /\b(repairs?|jobs?|technicians?|stuck|blocked)\b/.test(focus))) {
    lines.push("Jobs to look at first:", ...details.heldUpJobs.slice(0, 5).map((j) =>
      `- ${j.job}, ${j.device}: ${j.why.join(", ")}. Received ${j.daysSinceReceived < 1 ? "today" : `${count(j.daysSinceReceived, "day")} ago`}${j.hasTechnician ? "" : ", no technician yet"}.`));
  }
  if (details.overdueInvoices.length > 0 && !OWED_BY_US.test(focus) && (broad || /\b(owed?|owes|owing|unpaid|invoices?|cash|money|income)\b/.test(focus))) {
    lines.push("Client invoices overdue the longest:", ...details.overdueInvoices.slice(0, 5).map((i) =>
      `- ${i.invoice}: ${money(i.owed, data.currency)}, ${i.daysOverdue < 1 ? "due today" : `${count(i.daysOverdue, "day")} late`}.`));
  }
  if (details.spendingByCategory.length > 0 && /\b(expenses?|spen[dt]|spending|costs?|profit|income|cash)\b/.test(focus)) {
    lines.push("Where the spending went this month:", ...details.spendingByCategory.slice(0, 5).map((c) =>
      `- ${c.category}: ${money(c.thisMonth, data.currency)}, against ${money(c.sameDaysLastMonth, data.currency)} in the same days last month.`));
  }
  return lines;
}

export function fallbackAnswer(question: string, data: FallbackData, details?: BusinessDetail) {
  const lines = aboutTheQuestion(question, data);
  if (details) lines.push(...namedRecords(question, data, details));
  // The page lists all of this beside the answer; said again only when the
  // question itself got nothing of its own.
  const watch = details && lines.length > 0 ? [] : watchList(data);
  if (watch.length > 0) lines.push("What to watch:", ...watch.map((r, i) => `${i + 1}. ${r}`));
  lines.push("What to do next:", ...nextSteps(data).map((a, i) => `${i + 1}. ${a}`));
  // A list sits directly under its heading; everything else gets a gap.
  return lines.reduce((text, line) => `${text}${/^(- |\d+\. )/.test(line) ? "\n" : "\n\n"}${line}`);
}

export type AssistantTrouble = "busy" | "settings" | "down" | "limit";

/**
 * The line that goes above the figures when the assistant itself could not
 * answer. It says what happened and what to do, and nothing about why.
 */
export function assistantDownNote(trouble: AssistantTrouble): string {
  if (trouble === "busy") {
    return "The assistant is busy right now. Here is what your figures say. Ask again in a few minutes for a fuller answer.";
  }
  if (trouble === "settings") {
    return "The assistant is switched off for now. Here is what your figures say. If it stays this way, contact support.";
  }
  if (trouble === "limit") {
    return "This business has used today's AI answers. Here is what your figures say. Ask again tomorrow for a fuller answer.";
  }
  return "The assistant is not answering right now. Here is what your figures say. Ask again later for a fuller answer.";
}
