export type JobAttentionTab = "timeline" | "diagnosis" | "financials";
export type JobAttentionItem = { label: string; action: string; tab: JobAttentionTab };

/**
 * What a job asks staff to do next, shown as "Needs attention" on the job.
 *
 * A job that has only just been taken in asks for nothing: the client was at
 * the counter a moment ago and diagnosis is the next step anyway, so four
 * alerts on a brand-new job were noise that taught people to ignore the box.
 * A job being diagnosed is likewise not told its diagnosis is missing, and a
 * finished unpaid job says so once.
 */
export function jobAttentionItems(job: {
  /** A business with trade stages (lib/trades): no fault or parts words. */
  staged?: boolean;
  status: string;
  hasEta: boolean;
  communicationStatus: string | null;
  hasClientContact: boolean;
  hasDiagnosis: boolean;
  hasPartsNote: boolean;
  invoiced: boolean;
  billValue: number;
  balanceDue: number;
}): JobAttentionItem[] {
  const justReceived = job.status === "RECEIVED";
  const completed = job.status === "COMPLETED";
  const owes = job.billValue > 0 && job.balanceDue > 0;
  const awaitingDecision =
    job.status === "AWAITING_APPROVAL" &&
    (!job.communicationStatus || job.communicationStatus === "NONE" || job.communicationStatus === "AWAITING_RESPONSE");

  const items: Array<JobAttentionItem | null> = [
    !job.hasEta && !justReceived
      ? { label: "ETA not set", action: "Add an ETA so the client knows when to expect progress.", tab: "timeline" }
      : null,
    awaitingDecision
      ? { label: "Client decision not updated", action: "Record whether the client approved, declined, or still needs follow-up.", tab: "timeline" }
      : null,
    !job.hasClientContact && !justReceived
      ? { label: "Last client contact not recorded", action: "Add the latest client update or follow-up note.", tab: "timeline" }
      : null,
    !job.hasDiagnosis && !justReceived && job.status !== "DIAGNOSING"
      ? job.staged
        ? { label: "Work notes missing", action: "Record what was found and the next step.", tab: "diagnosis" }
        : { label: "Diagnosis missing", action: "Capture the fault found and recommended next step.", tab: "diagnosis" }
      : null,
    !job.hasPartsNote && ["DIAGNOSING", "IN_REPAIR", "WAITING_FOR_PARTS"].includes(job.status)
      ? job.staged
        ? { label: "Materials not recorded", action: "Record the materials needed or confirm none are required.", tab: "diagnosis" }
        : { label: "Parts not recorded", action: "Record needed parts or confirm none are required.", tab: "diagnosis" }
      : null,
    completed && !job.invoiced
      ? { label: "Completed but not invoiced", action: "Generate the client invoice.", tab: "financials" }
      : null,
    completed && owes
      ? { label: "Completed but unpaid", action: "Follow up client payment or record received money.", tab: "financials" }
      : null,
    !completed && owes
      ? { label: "Client still owes a balance", action: "Follow up payment or record money received.", tab: "financials" }
      : null,
  ];
  return items.filter((item): item is JobAttentionItem => item !== null);
}
