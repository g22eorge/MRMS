import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { dialledPhone, isPlausiblePhone } from "@/lib/phone";
import { isEmailOrEmpty, isPastDay, PAST_DAY, slipGaps, slipSubmitStep, type SlipData, WRONG_COURIER_PHONE, WRONG_EMAIL, WRONG_PHONE } from "@/lib/repairs/request-slip";

/**
 * The public "send in a repair" slip. Two faults found on the running page:
 *
 *  - Pressing Continue on step 2 sent the request. React reused the Continue
 *    button's element for "Send it in", so the click that advanced the pane
 *    also submitted the form: the customer met a server error before choosing
 *    anything, and one who had gone Back from a complete step 3 sent the
 *    request without pressing Send.
 *  - A phone number of two digits was accepted and stored, on a form whose
 *    promise is a quote sent to that number.
 */
const complete: SlipData = {
  customer_name: "Sarah Namutebi",
  phone: "0772 006 344",
  email: "",
  device_type: "PHONE_ANDROID",
  brand: "Tecno",
  problem_description: "Won't charge",
  handover_method: "SELF_DROPOFF",
  preferred_dropoff_date: "2099-12-07",
  pickup_address: "",
  preferred_pickup_date: "",
  delivery_person_name: "",
  delivery_person_phone: "",
};

describe("a phone number someone can be reached on", () => {
  it("accepts local and international forms", () => {
    for (const ok of ["0772006344", "0772 006 344", "+256 772 006344", "772006344", "+44 20 7946 0958", "0044 20 7946 0958", "(0754) 006-344", "256754006344", "0414 123 456"]) {
      expect(isPlausiblePhone(ok)).toBe(true);
    }
  });

  it("refuses what cannot be dialled", () => {
    for (const bad of ["", "   ", "12", "07720063", "call me", "1234567890123456", "9754006344", "07540063441", "2567540063441", "0954006344", "0654006344", "256754006", "+754006344", "+0754006344"]) {
      expect(isPlausiblePhone(bad)).toBe(false);
    }
  });
});

describe("how a number is saved", () => {
  it("writes one Ugandan number one way, however it was typed", () => {
    for (const typed of ["0754006344", "754 006 344", "(0754) 006-344", "256754006344", "+256 754 006344", "00256754006344", "+256 (0)754 006 344", "+256 0754 006 344", "\u202a+256 754 006 344\u202c"]) {
      expect(dialledPhone(typed)).toBe("+256754006344");
    }
  });

  it("keeps the country code of a number from elsewhere", () => {
    for (const typed of ["+44 20 7946 0958", "0044 20 7946 0958", "(+44) 20 7946 0958", "+44 (0)20 7946 0958", "\u202a+44 20 7946 0958"]) {
      expect(dialledPhone(typed)).toBe("+442079460958");
    }
    expect(dialledPhone("+254 712 345 678")).toBe("+254712345678");
  });
});

describe("what each step of the slip still needs", () => {
  it("asks for a reachable phone number on step 2", () => {
    expect(slipGaps(2, { ...complete, phone: "12" })).toEqual([WRONG_PHONE]);
    expect(slipGaps(2, { ...complete, phone: "" })).toEqual(["We need a phone number to send the quote to."]);
    expect(slipGaps(2, complete)).toEqual([]);
  });

  it("asks for the courier's reachable number", () => {
    const courier = { ...complete, handover_method: "SEND_WITH_DELIVERY_PERSON", delivery_person_name: "Musa" };
    expect(slipGaps(3, { ...courier, delivery_person_phone: "" })).toEqual(["Give us the courier's name and number."]);
    expect(slipGaps(3, { ...courier, delivery_person_phone: "99" })).toEqual([WRONG_COURIER_PHONE]);
    expect(slipGaps(3, { ...courier, delivery_person_phone: "0701 100 005" })).toEqual([]);
  });

  it("takes no email, and refuses one that is not an address", () => {
    expect(slipGaps(2, { ...complete, email: "sarah@example.com" })).toEqual([]);
    expect(slipGaps(2, { ...complete, email: "not-an-email" })).toEqual([WRONG_EMAIL]);
    for (const ok of ["first.last@mail.example.co.ug", "a+b@example.com", "o'neil@example.com"]) expect(isEmailOrEmpty(ok)).toBe(true);
    for (const bad of ["a@x.com,b@y.com", "a@x.com;b@y.com", "A <a@x.com>", "a@b..com", "a@.b.com", ".x@b.com", "x.@b.com", "a@b.com."]) expect(isEmailOrEmpty(bad)).toBe(false);
  });

  it("refuses an enormous email at once, without working through it", () => {
    const started = performance.now();
    expect(isEmailOrEmpty(`a@${".".repeat(200_000)}@`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("says an answer is too long on the step that asks for it", () => {
    expect(slipGaps(1, { ...complete, problem_description: "x".repeat(2001) })).toEqual([
      "The description of the problem is too long. Use at most 2000 characters.",
    ]);
  });

  it("refuses a day that has passed, for drop-off and pickup", () => {
    expect(slipGaps(3, { ...complete, preferred_dropoff_date: "2020-01-01" })).toEqual([PAST_DAY]);
    const pickup = { ...complete, handover_method: "REQUEST_PICKUP", pickup_address: "Wandegeya" };
    expect(slipGaps(3, { ...pickup, preferred_pickup_date: "2020-01-01" })).toEqual([PAST_DAY]);
    expect(slipGaps(3, { ...pickup, preferred_pickup_date: "2099-01-01" })).toEqual([]);
    // Today counts, and a day written another way is not judged.
    expect(isPastDay("2026-12-13", "2026-12-13")).toBe(false);
    expect(isPastDay("2026-12-12", "2026-12-13")).toBe(true);
    expect(isPastDay("tomorrow", "2026-12-13")).toBe(false);
  });

  it("asks for the drop-off day on step 3", () => {
    expect(slipGaps(3, { ...complete, preferred_dropoff_date: "" })).toEqual(["Pick the day you'll bring it in."]);
  });
});

describe("submitting the slip", () => {
  it("moves on from an earlier step and never sends, however complete the slip is", () => {
    expect(slipSubmitStep(1, complete)).toEqual({ advanceTo: 2 });
    expect(slipSubmitStep(2, complete)).toEqual({ advanceTo: 3 });
  });

  it("stays on the step that is incomplete", () => {
    expect(slipSubmitStep(2, { ...complete, phone: "12" })).toEqual({ gaps: [WRONG_PHONE] });
    expect(slipSubmitStep(3, { ...complete, preferred_dropoff_date: "" })).toEqual({ gaps: ["Pick the day you'll bring it in."] });
  });

  it("sends only from a complete last step", () => {
    expect(slipSubmitStep(3, complete)).toEqual({ send: true });
  });

  it("is what the form and the server use", () => {
    const form = readFileSync("components/public/RepairRequestForm.tsx", "utf8");
    expect(form).toContain("slipSubmitStep(pane, data)");
    // Distinct keys, so the Continue button's element is never reused as Send.
    expect(form).toContain('key="continue"');
    expect(form).toContain('key="send"');
    const route = readFileSync("app/api/repair-requests/route.ts", "utf8");
    expect(route).toContain("isPlausiblePhone(");
  });
});
