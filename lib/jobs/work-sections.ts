export type JobWorkSection = "diagnosis" | "external" | "parts" | "repair" | "client";

/**
 * Which parts of a job's work tab start open on a phone.
 *
 * The tab holds five forms, close to five screens of scrolling. At any stage
 * staff are filling in one or two of them, so those open and the rest wait
 * behind their titles. A laptop has the room and shows them all.
 */
export function openWorkSections(status: string, facts: { hasDiagnosis?: boolean } = {}): JobWorkSection[] {
  const forStage = sectionsForStage(status);
  // A job further along with no diagnosis written is asked for one, so the
  // form it is asked to fill in must not be the one that is closed.
  if (facts.hasDiagnosis === false && !forStage.includes("diagnosis")) return ["diagnosis", ...forStage];
  return forStage;
}

function sectionsForStage(status: string): JobWorkSection[] {
  switch (status) {
    case "REFERRED":
    case "PENDING_EXTERNAL_ASSIGNMENT":
    case "ASSIGNED_ONE_TIME_EXTERNAL":
    case "IN_EXTERNAL_REPAIR":
    case "RETURNED_FROM_EXTERNAL":
      // The outside technician form only exists once one is recorded; their
      // findings are written in the diagnosis form, so it opens too.
      return ["diagnosis", "external"];
    case "AWAITING_APPROVAL":
      return ["client"];
    case "IN_REPAIR":
    case "WAITING_FOR_PARTS":
      return ["parts", "repair"];
    case "READY_FOR_PICKUP":
    case "DELIVERED":
    case "COMPLETED":
    case "CLOSED":
      return ["repair"];
    default:
      return ["diagnosis"];
  }
}
