import { describe, expect, test } from "bun:test";

import { metaErrorCodeFromText, whatsappErrorCode } from "@/lib/notifications/meta-error";

describe("Meta error codes from error text", () => {
  test("reads the code from Meta's JSON body", () => {
    expect(metaErrorCodeFromText('Media upload failed: 400 {"error":{"message":"(#133010) Account not registered","code":133010}}')).toBe("133010");
  });
  test("falls back to the (#code) in the message", () => {
    expect(metaErrorCodeFromText("(#131047) Re-engagement message")).toBe("131047");
  });
  test("no code, no guess", () => {
    expect(metaErrorCodeFromText("WhatsApp not configured")).toBeNull();
    expect(metaErrorCodeFromText(null)).toBeNull();
  });
  test("outbox code prefers the provider's code, then the text", () => {
    expect(whatsappErrorCode("131026", "anything")).toBe("API_ERROR_131026");
    expect(whatsappErrorCode(undefined, '{"error":{"code":133010}}')).toBe("API_ERROR_133010");
    expect(whatsappErrorCode(undefined, "No media ID returned")).toBe("SEND_ERROR");
  });
});
