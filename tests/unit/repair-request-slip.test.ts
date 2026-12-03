import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { isPlausiblePhone } from "@/lib/phone";
import { slipGaps, slipSubmitStep, type SlipData } from "@/lib/repairs/request-slip";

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
  device_type: "PHONE_ANDROID",
  brand: "Tecno",
  problem_description: "Won't charge",
  handover_method: "SELF_DROPOFF",
  preferred_dropoff_date: "2026-12-07",
  pickup_address: "",
  preferred_pickup_date: "",
  delivery_person_name: "",
  delivery_person_phone: "",
};

describe("a phone number someone can be reached on", () => {
  it("accepts local and international forms", () => {
    for (const ok of ["0772006344", "0772 006 344", "+256 772 006344", "772006344", "+44 20 7946 0958"]) {
      expect(isPlausiblePhone(ok)).toBe(true);
    }
  });

  it("refuses what cannot be dialled", () => {
    for (const bad of ["", "   ", "12", "07720063", "call me", "1234567890123456"]) {
      expect(isPlausiblePhone(bad)).toBe(false);
    }
  });
});

describe("what each step of the slip still needs", () => {
  it("asks for a reachable phone number on step 2", () => {
    expect(slipGaps(2, { ...complete, phone: "12" })).toEqual(["That phone number looks too short. Enter the full number."]);
    expect(slipGaps(2, { ...complete, phone: "" })).toEqual(["We need a phone number to send the quote to."]);
    expect(slipGaps(2, complete)).toEqual([]);
  });

  it("asks for the courier's reachable number", () => {
    const courier = { ...complete, handover_method: "SEND_WITH_DELIVERY_PERSON", delivery_person_name: "Musa" };
    expect(slipGaps(3, { ...courier, delivery_person_phone: "" })).toEqual(["Give us the courier's name and number."]);
    expect(slipGaps(3, { ...courier, delivery_person_phone: "99" })).toEqual(["The courier's number looks too short. Enter the full number."]);
    expect(slipGaps(3, { ...courier, delivery_person_phone: "0701 100 005" })).toEqual([]);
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
    expect(slipSubmitStep(2, { ...complete, phone: "12" })).toEqual({ gaps: ["That phone number looks too short. Enter the full number."] });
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
