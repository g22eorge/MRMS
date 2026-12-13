import { eatDateKey } from "@/lib/date-eat";
import { isPlausiblePhone } from "@/lib/phone";
import { EMAIL_LIMIT, repairRequestSizeErrors } from "@/lib/repairs/request-limits";

// One address, with no empty part between dots: a comma would add a second
// recipient, and the email service refuses "a@b..com".
const EMAIL = /^[^@\s,;<>.]+(\.[^@\s,;<>.]+)*@[^@\s,;<>.]+(\.[^@\s,;<>.]+)+$/;

export const WRONG_EMAIL = "That email address does not look right. Check it, or leave it empty.";
export const WRONG_PHONE = "That phone number does not look right. Check it. Outside Uganda, start with + and the country code.";
export const WRONG_COURIER_PHONE = "The courier's number does not look right. Check it. Outside Uganda, start with + and the country code.";
export const PAST_DAY = "That day has passed. Pick today or a later day.";

/**
 * Empty is fine: the email is optional. Length first: the pattern slows down
 * sharply on very long text, and anyone can post to the public form.
 */
export function isEmailOrEmpty(value: string | null | undefined): boolean {
  const email = (value ?? "").trim();
  return email === "" || (email.length <= EMAIL_LIMIT && EMAIL.test(email));
}

/** A YYYY-MM-DD day before today in Kampala. Any other wording is left alone. */
export function isPastDay(value: string | null | undefined, today: string = eatDateKey()): boolean {
  const day = (value ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && day < today;
}

/**
 * The rules of the public "send in a repair" slip: what each of its three steps
 * needs, and what pressing its button does. The form draws; this decides. The
 * server validates the whole payload again regardless.
 */
export type SlipPane = 1 | 2 | 3;

export type SlipData = {
  customer_name: string;
  phone: string;
  email: string;
  device_type: string;
  brand: string;
  model?: string;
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
  // Said on the step that holds the box, not after the last one.
  if (pane === 1) {
    const { brand, model, problem_description } = data;
    gaps.push(...repairRequestSizeErrors({ brand, model, problem_description }));
    if (!data.device_type) gaps.push("Choose what kind of device it is.");
    if (!data.brand.trim()) gaps.push("Tell us the make — Samsung, Apple, HP…");
    if (!data.problem_description.trim()) gaps.push("Describe what it's doing.");
  }
  if (pane === 2) {
    gaps.push(...repairRequestSizeErrors({ customer_name: data.customer_name }));
    if (!data.customer_name.trim()) gaps.push("We need a name to put on the job.");
    if (!data.phone.trim()) gaps.push("We need a phone number to send the quote to.");
    else if (!isPlausiblePhone(data.phone)) gaps.push(WRONG_PHONE);
    if (!isEmailOrEmpty(data.email)) gaps.push(WRONG_EMAIL);
  }
  if (pane === 3) {
    if (data.handover_method === "REQUEST_PICKUP") gaps.push(...repairRequestSizeErrors({ pickup_address: data.pickup_address }));
    if (data.handover_method === "SEND_WITH_DELIVERY_PERSON") gaps.push(...repairRequestSizeErrors({ delivery_person_name: data.delivery_person_name }));
    if (!data.handover_method) gaps.push("Choose how the device gets to us.");
    if (data.handover_method === "SELF_DROPOFF" && !data.preferred_dropoff_date)
      gaps.push("Pick the day you'll bring it in.");
    if (data.handover_method === "SELF_DROPOFF" && isPastDay(data.preferred_dropoff_date)) gaps.push(PAST_DAY);
    if (data.handover_method === "REQUEST_PICKUP" && !data.pickup_address.trim())
      gaps.push("Where should we collect it?");
    if (data.handover_method === "REQUEST_PICKUP" && !data.preferred_pickup_date)
      gaps.push("Pick the day we should collect it.");
    if (data.handover_method === "REQUEST_PICKUP" && isPastDay(data.preferred_pickup_date)) gaps.push(PAST_DAY);
    if (data.handover_method === "SEND_WITH_DELIVERY_PERSON") {
      if (!data.delivery_person_name.trim() || !data.delivery_person_phone.trim())
        gaps.push("Give us the courier's name and number.");
      else if (!isPlausiblePhone(data.delivery_person_phone))
        gaps.push(WRONG_COURIER_PHONE);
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
