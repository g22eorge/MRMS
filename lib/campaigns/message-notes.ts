/**
 * What a person writing a campaign is told about the message: how long a text
 * is and what it costs, and what WhatsApp will do to it. Pure, so the form and
 * the page say the same thing.
 */
import type { CampaignType } from "@prisma/client";

import { OPT_OUT_LINE, personalised } from "@/lib/campaigns/rules";
import { smsShape, smsWarnings } from "@/lib/campaigns/sms-length";

/** The name an example message is addressed to. */
export const EXAMPLE_NAME = "Sarah";

/** What to say under the message, for the way it will be sent. */
export function messageNotes(type: CampaignType, body: string, name: string = EXAMPLE_NAME): { length: string | null; warnings: string[] } {
  const text = personalised(body, name);
  if (type === "SMS") {
    const shape = smsShape(text);
    return {
      length: shape.parts === 0 ? null : `${shape.length} characters, ${shape.parts} text ${shape.parts === 1 ? "message" : "messages"}`,
      warnings: [
        ...smsWarnings(shape),
        ...(body.includes("{name}") ? ["A longer name makes a longer message."] : []),
      ],
    };
  }
  if (type === "WHATSAPP") {
    return {
      length: null,
      warnings: [
        `Someone who wrote to you in the last 24 hours gets this as typed, with "${OPT_OUT_LINE}" under it. Everyone else gets it through your approved template.`,
        ...(/\n/.test(body.trim()) ? ["Through the template, new lines become spaces."] : []),
        ...(text.length > 1000 ? ["Through the template, anything after 1,000 characters is cut off."] : []),
      ],
    };
  }
  if (type === "CALL") return { length: null, warnings: ["Nothing is sent. This is what to say when you phone each person."] };
  return { length: null, warnings: [] };
}
