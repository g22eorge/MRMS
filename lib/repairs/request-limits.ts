/**
 * Limits for the public repair-request form (app/api/repair-requests).
 *
 * The form is anonymous, so its input is bounded here before anything is
 * stored, and the WhatsApp confirmation it sends in the shop's name carries
 * none of the visitor's text: otherwise anyone could use the shop's number
 * to send a message of their own to a number of their choosing.
 */

export const MAX_DEVICES_PER_REQUEST = 10;

const SHORT_LIMIT = 120;
export const EMAIL_LIMIT = 254;
const LONG_LIMIT = 2000;

const LONG_FIELDS = new Set([
  "problem_description",
  "issue_description",
  "dropoff_notes",
  "delivery_notes",
  "pickup_notes",
  "pickup_address",
  "pickup_landmark",
]);

/** What the customer calls each box they can type in. */
const FIELD_NAMES: Record<string, string> = {
  customer_name: "Your name",
  phone: "The phone number",
  customer_phone: "The phone number",
  email: "The email address",
  customer_email: "The email address",
  brand: "The make",
  device_brand: "The make",
  model: "The model",
  device_model: "The model",
  problem_description: "The description of the problem",
  issue_description: "The description of the problem",
  pickup_address: "The pickup address",
  delivery_person_name: "The courier's name",
  delivery_person_phone: "The courier's phone number",
};

function limitFor(field: string): number {
  if (LONG_FIELDS.has(field)) return LONG_LIMIT;
  if (field === "email" || field === "customer_email") return EMAIL_LIMIT;
  return SHORT_LIMIT;
}

function fieldErrors(record: Record<string, unknown>, prefix: string): string[] {
  const errors: string[] = [];
  for (const [field, value] of Object.entries(record)) {
    if (typeof value !== "string") continue;
    const limit = limitFor(field);
    if (value.length > limit) errors.push(`${prefix}${FIELD_NAMES[field] ?? "One of the answers"} is too long. Use at most ${limit} characters.`);
  }
  return errors;
}

/** Every text field over its limit, and too many devices; empty when fine. */
export function repairRequestSizeErrors(body: Record<string, unknown>): string[] {
  const errors = fieldErrors(body, "");
  if (Array.isArray(body.devices)) {
    if (body.devices.length > MAX_DEVICES_PER_REQUEST) {
      errors.push(`At most ${MAX_DEVICES_PER_REQUEST} devices per request`);
      return errors;
    }
    body.devices.forEach((device, index) => {
      if (device && typeof device === "object") {
        errors.push(...fieldErrors(device as Record<string, unknown>, `Device ${index + 1}: `));
      }
    });
  }
  return errors;
}

/** The confirmation sent to the number on the form: request numbers and device types only. */
export function repairRequestConfirmationText(input: {
  orgName: string;
  requests: Array<{ requestNumber: string; deviceType: string }>;
}): string {
  const { orgName, requests } = input;
  if (requests.length > 1) {
    const lines = requests.map((r) => `• ${r.requestNumber} (${r.deviceType.replace(/_/g, " ")})`).join("\n");
    return `Hello,\n\nThank you for submitting your repair requests.\n\nYour requests have been received and logged successfully:\n\n${lines}\n\nOur team will contact you shortly with next steps, including device drop-off/pick-up guidance and the diagnosis timeline.\n\nBest regards,\n${orgName}`;
  }
  return `Hello,\n\nThank you for submitting your repair request (${requests[0]?.requestNumber ?? ""}).\n\nYour request has been received and logged successfully. Our team will contact you shortly with next steps, including device drop-off/pick-up guidance and the diagnosis timeline.\n\nBest regards,\n${orgName}`;
}

/**
 * The same confirmation by email, for a customer who gave an address. Like the
 * WhatsApp one it carries nothing the visitor typed. `contacts` is the shop's
 * own saved numbers, as written on its documents ("0772... | 0754...").
 */
export function repairRequestConfirmationEmail(input: {
  orgName: string;
  contacts: string;
  requests: Array<{ requestNumber: string; deviceType: string }>;
}): { subject: string; body: string } {
  const { orgName, requests } = input;
  const several = requests.length > 1;
  const contacts = input.contacts.split("|").map((part) => part.trim()).filter(Boolean).join(" or ");
  const received = several
    ? `We have received your ${requests.length} repair requests:\n\n${requests.map((r) => `- ${r.requestNumber} (${r.deviceType.replace(/_/g, " ").toLowerCase()})`).join("\n")}`
    : `We have received your repair request. Your request number is ${requests[0]?.requestNumber ?? ""}.`;
  return {
    subject: several ? `We have received your ${requests.length} repair requests` : `We have received your repair request ${requests[0]?.requestNumber ?? ""}`.trim(),
    body: [
      "Hello,",
      received,
      "We will contact you about the next steps.",
      ...(contacts ? [`Questions? Call ${contacts}.`] : []),
      "If you did not ask for a repair, please ignore this email.",
      orgName,
    ].join("\n\n"),
  };
}
