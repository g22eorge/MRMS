import { describe, expect, test } from "bun:test";

import {
  OPT_OUT_LINE,
  campaignKeyword,
  insideReplyWindow,
  personalised,
  phoneSpellings,
  templateValues,
  wallTimeIn,
  wallTimeValue,
  whatsappKey,
  withOptOutLine,
} from "@/lib/campaigns/rules";

describe("what a reply to a campaign means", () => {
  test("STOP alone opts out, whatever its case or punctuation", () => {
    expect(campaignKeyword("STOP")).toBe("STOP");
    expect(campaignKeyword(" stop. ")).toBe("STOP");
    expect(campaignKeyword("Unsubscribe!")).toBe("STOP");
    expect(campaignKeyword("Stop all.")).toBe("STOP ALL");
  });

  test("START alone opts back in", () => {
    expect(campaignKeyword("start")).toBe("START");
  });

  test("a sentence that contains the word is a customer talking", () => {
    expect(campaignKeyword("Please stop by tomorrow")).toBeNull();
    expect(campaignKeyword("When do you start?")).toBeNull();
    expect(campaignKeyword("")).toBeNull();
    expect(campaignKeyword(null)).toBeNull();
  });
});

describe("what a campaign message says", () => {
  test("the name replaces every {name}", () => {
    expect(personalised("Hi {name}. {name}, 10% off.", "Amina")).toBe("Hi Amina. Amina, 10% off.");
  });

  test("a person with no name is greeted as there", () => {
    expect(personalised("Hi {name}", "  ")).toBe("Hi there");
  });

  test("free text ends with how to stop, once", () => {
    const once = withOptOutLine("Sale on Friday");
    expect(once).toBe(`Sale on Friday\n\n${OPT_OUT_LINE}`);
    expect(withOptOutLine(once)).toBe(once);
  });

  test("a template value is one line", () => {
    expect(templateValues("Hi {name},\n\n10% off\tscreens   today", "Amina")).toEqual(["Amina", "Hi Amina, 10% off screens today"]);
  });
});

describe("when WhatsApp accepts free text", () => {
  const now = new Date("2026-12-06T12:00:00Z");

  test("to someone who wrote an hour ago", () => {
    expect(insideReplyWindow(new Date("2026-12-06T11:00:00Z"), now)).toBe(true);
  });

  test("not to someone who wrote a day ago, or in the window's last minutes", () => {
    expect(insideReplyWindow(new Date("2026-12-05T12:00:00Z"), now)).toBe(false);
    expect(insideReplyWindow(new Date("2026-12-05T12:05:00Z"), now)).toBe(false);
  });

  test("not to someone who never wrote", () => {
    expect(insideReplyWindow(null, now)).toBe(false);
  });
});

describe("matching a number however it was typed", () => {
  test("local and international forms share one key", () => {
    expect(whatsappKey("0772 123456")).toBe("256772123456");
    expect(whatsappKey("+256772123456")).toBe("256772123456");
  });

  test("the spellings cover local, international and bare digits", () => {
    expect(phoneSpellings("0772123456").sort()).toEqual(["+256772123456", "0772123456", "256772123456"].sort());
  });
});

describe("a send time typed in the organisation's own time", () => {
  test("half past two in Kampala is half past eleven UTC", () => {
    expect(wallTimeIn("2026-12-06T14:30", "Africa/Kampala")?.toISOString()).toBe("2026-12-06T11:30:00.000Z");
  });

  test("UTC is read as typed", () => {
    expect(wallTimeIn("2026-12-06T14:30", "UTC")?.toISOString()).toBe("2026-12-06T14:30:00.000Z");
  });

  test("nothing typed is no time", () => {
    expect(wallTimeIn("", "Africa/Kampala")).toBeNull();
    expect(wallTimeIn("tomorrow", "Africa/Kampala")).toBeNull();
  });

  test("a saved time is shown back as the organisation's clock reads it", () => {
    expect(wallTimeValue(new Date("2026-12-06T11:30:00.000Z"), "Africa/Kampala")).toBe("2026-12-06T14:30");
    expect(wallTimeValue(new Date("2026-12-31T22:05:00.000Z"), "Africa/Kampala")).toBe("2027-01-01T01:05");
    expect(wallTimeValue(null, "Africa/Kampala")).toBe("");
  });
});

describe("what staff are told when an SMS is refused", () => {
  test("a refused sign-in points at the settings, not at a status code", async () => {
    const { smsRequestFailure } = await import("@/lib/notifications/sms-format");
    expect(smsRequestFailure(401)).toBe("The SMS account refused the sign-in. Check the SMS username and key in Settings, Notifications.");
    expect(smsRequestFailure(503)).toBe("The SMS service is not answering. Try again later.");
    expect(smsRequestFailure(400)).toBe("The SMS service refused the message (code 400).");
  });
});
