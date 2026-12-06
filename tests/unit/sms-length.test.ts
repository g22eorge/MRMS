/** A text message is counted the way the networks charge for it. */
import { expect, test } from "bun:test";

import { smsShape, smsWarnings } from "@/lib/campaigns/sms-length";

test("plain text: 160 in one message, then 153 in each part", () => {
  expect(smsShape("")).toEqual({ length: 0, parts: 0, special: [] });
  expect(smsShape("a".repeat(160))).toMatchObject({ length: 160, parts: 1 });
  expect(smsShape("a".repeat(161))).toMatchObject({ length: 161, parts: 2 });
  expect(smsShape("a".repeat(306))).toMatchObject({ parts: 2 });
  expect(smsShape("a".repeat(307))).toMatchObject({ parts: 3 });
});

test("a bracket or a euro sign takes the room of two", () => {
  expect(smsShape("[10% off] €5")).toMatchObject({ length: 15, special: [] });
});

test("one character outside the alphabet shortens every message to 70", () => {
  expect(smsShape("Hi there 😀")).toMatchObject({ length: 11, parts: 1, special: ["😀"] });
  expect(smsShape(`${"a".repeat(69)}’`)).toMatchObject({ length: 70, parts: 1 });
  expect(smsShape(`${"a".repeat(70)}’`)).toMatchObject({ length: 71, parts: 2 });
  expect(smsShape(`${"a".repeat(133)}’`)).toMatchObject({ parts: 2 });
  expect(smsShape(`${"a".repeat(134)}’`)).toMatchObject({ parts: 3 });
});

test("one plain part needs no warning; more parts and odd characters each get one", () => {
  expect(smsWarnings(smsShape("Hi Sarah, 10% off screens this week."))).toEqual([]);
  expect(smsWarnings(smsShape("a".repeat(200)))).toEqual(["This goes as 2 text messages joined together, and each one is charged."]);
  const odd = smsWarnings(smsShape("Don’t miss it"));
  expect(odd).toHaveLength(1);
  expect(odd[0]).toContain("’ is not a plain text character");
});

const { messageNotes } = await import("@/lib/campaigns/message-notes");

test("under the message: the length of a text, and what WhatsApp does to it", () => {
  expect(messageNotes("SMS", "Hi {name}, 10% off screens.", "Jo")).toEqual({
    length: "23 characters, 1 text message",
    warnings: ["A longer name makes a longer message."],
  });
  expect(messageNotes("SMS", "a".repeat(200)).length).toBe("200 characters, 2 text messages");
  expect(messageNotes("SMS", "").length).toBeNull();
  expect(messageNotes("EMAIL", "Hello")).toEqual({ length: null, warnings: [] });
  const whatsapp = messageNotes("WHATSAPP", "Line one\nLine two").warnings;
  expect(whatsapp[0]).toContain("Reply STOP to stop these offers.");
  expect(whatsapp).toContain("Through the template, new lines become spaces.");
  expect(messageNotes("WHATSAPP", "One line").warnings).toHaveLength(1);
});
