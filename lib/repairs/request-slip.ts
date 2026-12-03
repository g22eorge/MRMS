import { isPlausiblePhone } from "@/lib/phone";

/**
 * The rules of the public "send in a repair" slip: what each of its three steps
 * needs, and what pressing its button does. The form draws; this decides. The
 * server validates the whole payload again regardless.
 */
export type SlipPane = 1 | 2 | 3;

export type SlipData = {
  customer_name: string;
  phone: string;
  device_type: string;
  brand: string;
  problem_description: string;
  handover_method: string;
  preferred_dropoff_date: string;
  pickup_address: string;
  preferred_pickup_date: string;
  delivery_person_name: string;
  delivery_person_phone: string;
};

/** What this step still needs before the customer can move on. */
export function slipGaps(pane: SlipPane, data: SlipData): string[] {
  const gaps: string[] = [];
  if (pane === 1) {
    if (!data.device_type) gaps.push("Choose what kind of device it is.");
    if (!data.brand.trim()) gaps.push("Tell us the make — Samsung, Apple, HP…");
    if (!data.problem_description.trim()) gaps.push("Describe what it's doing.");
  }
  if (pane === 2) {
    if (!data.customer_name.trim()) gaps.push("We need a name to put on the job.");
    if (!data.phone.trim()) gaps.push("We need a phone number to send the quote to.");
    else if (!isPlausiblePhone(data.phone)) gaps.push("That phone number looks too short. Enter the full number.");
  }
  if (pane === 3) {
    if (!data.handover_method) gaps.push("Choose how the device gets to us.");
    if (data.handover_method === "SELF_DROPOFF" && !data.preferred_dropoff_date)
      gaps.push("Pick the day you'll bring it in.");
    if (data.handover_method === "REQUEST_PICKUP" && !data.pickup_address.trim())
      gaps.push("Where should we collect it?");
    if (data.handover_method === "REQUEST_PICKUP" && !data.preferred_pickup_date)
      gaps.push("Pick the day we should collect it.");
    if (data.handover_method === "SEND_WITH_DELIVERY_PERSON") {
      if (!data.delivery_person_name.trim() || !data.delivery_person_phone.trim())
        gaps.push("Give us the courier's name and number.");
      else if (!isPlausiblePhone(data.delivery_person_phone))
        gaps.push("The courier's number looks too short. Enter the full number.");
    }
  }
  return gaps;
}

/**
 * What submitting the form does on this step. Only a complete last step sends:
 * an earlier step moves on, so Enter in a field or a reused button can never
 * send a slip the customer has not finished.
 */
export function slipSubmitStep(pane: SlipPane, data: SlipData): { advanceTo: SlipPane } | { gaps: string[] } | { send: true } {
  const gaps = slipGaps(pane, data);
  if (gaps.length > 0) return { gaps };
  if (pane < 3) return { advanceTo: (pane + 1) as SlipPane };
  return { send: true };
}
