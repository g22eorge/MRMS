import { getOrgModules, OrgModule } from "@/lib/module-access";
import { clientIpFrom } from "@/lib/client-ip";
import { dialledPhone, isPlausiblePhone } from "@/lib/phone";
import { NextRequest, NextResponse } from "next/server";
import { sanitizeText, sanitizeOptionalText } from "@/lib/sanitize";
import { createRepairRequest } from "@/lib/repairs/request";
import { requestPhotoToken } from "@/lib/repair-requests/photo-token";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { repairRequestConfirmationEmail, repairRequestConfirmationText, repairRequestSizeErrors } from "@/lib/repairs/request-limits";
import { isEmailOrEmpty, isPastDay, PAST_DAY, WRONG_COURIER_PHONE, WRONG_EMAIL, WRONG_PHONE } from "@/lib/repairs/request-slip";
import { checkRateLimit, rateLimitHeaders } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { sendMessage, type SendMessageInput, type SendMessageResult } from "@/lib/notifications/whatsapp-outbox";
import { notifyRepairRequestReceived } from "@/lib/notifications";
import { commercialOrigin, commercialOrigins } from "@/lib/commercial-domain";
import { requestAlertRecipients } from "@/lib/repair-requests/public-form";
import { robotCheckOn, robotCheckPassed } from "@/lib/auth/robot-check";

const EIS_ORG_ID = "org_eis_01";
/** The most requests one business takes from its public form in an hour. */
const REQUESTS_PER_BUSINESS_HOUR = 60;

const ALLOWED_ORIGINS = new Set([
  process.env.ALLOWED_ORIGIN_1,
  process.env.ALLOWED_ORIGIN_2,
  "https://eagleinfosolutions.com",
  "https://care.eagleinfosolutions.com",
  "https://www.eagleinfosolutions.com",
  ...commercialOrigins(),
].filter(Boolean));

function getCorsHeaders(origin: string | null) {
  // Exact-match allowlist — no subdomain wildcard to prevent rogue-subdomain abuse.
  const isDev = process.env.NODE_ENV !== "production" && origin?.startsWith("http://localhost");
  const allowedOrigin =
    origin && (ALLOWED_ORIGINS.has(origin) || isDev)
      ? origin
      : commercialOrigin();

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

export async function OPTIONS(request: NextRequest) {
  const origin = request.headers.get("origin");
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(origin),
  });
}

/** One way of writing each number. The optional ones are not checked: those stay as written. */
function normalizeUgandaPhone(input: string): string {
  return dialledPhone(input) ?? input.trim();
}

const ALLOWED_DEVICE_TYPES = [
  "PHONE_ANDROID",
  "PHONE_IPHONE",
  "TABLET",
  "WINDOWS_PC",
  "MAC",
  "OTHER",
];

const ALLOWED_HANDOVER_METHODS = [
  "SELF_DROPOFF",
  "SEND_WITH_DELIVERY_PERSON",
  "REQUEST_PICKUP",
];

interface DeviceEntry {
  device_type: string;
  brand: string;
  model?: string;
  problem_description: string;
}

function validateCustomerAndHandover(body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const phone = body.phone || body.customer_phone;
  const handoverMethod = body.handover_method || "SELF_DROPOFF";

  if (!body.customer_name?.toString().trim()) errors.push("Customer name is required");
  if (!phone?.toString().trim()) errors.push("Phone is required");
  else if (!isPlausiblePhone(phone.toString())) errors.push(WRONG_PHONE);

  if (!isEmailOrEmpty((body.email || body.customer_email)?.toString())) errors.push(WRONG_EMAIL);

  const hm = handoverMethod?.toString().toLowerCase();
  if (hm === "self_dropoff") {
    if (!body.preferred_dropoff_date?.toString().trim() && !body.preferred_date?.toString().trim())
      errors.push("Preferred date is required for self drop-off");
    else if (isPastDay((body.preferred_dropoff_date || body.preferred_date)?.toString())) errors.push(PAST_DAY);
  }
  if (hm === "send_with_delivery_person") {
    if (!body.delivery_person_name?.toString().trim()) errors.push("Delivery person name is required");
    if (!body.delivery_person_phone?.toString().trim()) errors.push("Delivery person phone is required");
    else if (!isPlausiblePhone(body.delivery_person_phone.toString())) errors.push(WRONG_COURIER_PHONE);
  }
  if (hm === "request_pickup") {
    if (!body.pickup_address?.toString().trim()) errors.push("Pickup address is required");
    if (!body.preferred_pickup_date?.toString().trim()) errors.push("Preferred pickup date is required");
    else if (isPastDay(body.preferred_pickup_date.toString())) errors.push(PAST_DAY);
  }
  return errors;
}

function validateSingleDevice(body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (!body.device_type?.toString().trim()) errors.push("Device type is required");
  if (!(body.brand || body.device_brand)?.toString().trim()) errors.push("Device brand is required");
  if (!(body.problem_description || body.issue_description)?.toString().trim()) errors.push("Issue description is required");
  return errors;
}

function validateDeviceEntry(device: DeviceEntry, index: number): string[] {
  const errors: string[] = [];
  if (!device.device_type?.trim()) errors.push(`Device ${index + 1}: device_type is required`);
  else if (!ALLOWED_DEVICE_TYPES.includes(device.device_type.toUpperCase())) errors.push(`Device ${index + 1}: invalid device_type`);
  if (!device.brand?.trim()) errors.push(`Device ${index + 1}: brand is required`);
  if (!device.problem_description?.trim()) errors.push(`Device ${index + 1}: problem_description is required`);
  return errors;
}

function getClientIp(request: NextRequest): string {
  return clientIpFrom(request.headers);
}

function buildSharedFields(body: Record<string, unknown>, ip: string) {
  const phone = body.phone || body.customer_phone;
  const email = body.email || body.customer_email;
  const handoverMethod = ((body.handover_method as string) || "SELF_DROPOFF").toUpperCase() as
    "SELF_DROPOFF" | "SEND_WITH_DELIVERY_PERSON" | "REQUEST_PICKUP";

  return {
    customerName: sanitizeText((body.customer_name as string) || ""),
    phone: normalizeUgandaPhone((phone as string) || ""),
    email: email ? (sanitizeOptionalText(email as string) ?? undefined) : undefined,
    handoverMethod,
    preferredDropoffDate: (body.preferred_dropoff_date || body.preferred_date)
      ? sanitizeOptionalText((body.preferred_dropoff_date as string) || (body.preferred_date as string)) ?? undefined
      : undefined,
    preferredDropoffTime: body.preferred_dropoff_time ? sanitizeOptionalText(body.preferred_dropoff_time as string) ?? undefined : undefined,
    dropoffNotes: body.dropoff_notes ? sanitizeOptionalText(body.dropoff_notes as string) ?? undefined : undefined,
    deliveryPersonName: body.delivery_person_name ? sanitizeOptionalText(body.delivery_person_name as string) ?? undefined : undefined,
    deliveryPersonPhone: body.delivery_person_phone ? normalizeUgandaPhone(body.delivery_person_phone as string) : undefined,
    deliveryCompany: body.delivery_company ? sanitizeOptionalText(body.delivery_company as string) ?? undefined : undefined,
    dispatchDate: body.dispatch_date ? sanitizeOptionalText(body.dispatch_date as string) ?? undefined : undefined,
    expectedArrivalTime: body.expected_arrival_time ? sanitizeOptionalText(body.expected_arrival_time as string) ?? undefined : undefined,
    deliveryTrackingReference: body.delivery_tracking_reference ? sanitizeOptionalText(body.delivery_tracking_reference as string) ?? undefined : undefined,
    deliveryFeeResponsibility: body.delivery_fee_responsibility ? sanitizeOptionalText(body.delivery_fee_responsibility as string) ?? undefined : undefined,
    deliveryNotes: body.delivery_notes ? sanitizeOptionalText(body.delivery_notes as string) ?? undefined : undefined,
    pickupAddress: body.pickup_address ? sanitizeOptionalText(body.pickup_address as string) ?? undefined : undefined,
    pickupLandmark: body.pickup_landmark ? sanitizeOptionalText(body.pickup_landmark as string) ?? undefined : undefined,
    preferredPickupDate: body.preferred_pickup_date ? sanitizeOptionalText(body.preferred_pickup_date as string) ?? undefined : undefined,
    preferredPickupTime: body.preferred_pickup_time ? sanitizeOptionalText(body.preferred_pickup_time as string) ?? undefined : undefined,
    alternateContactPerson: body.alternate_contact_person ? sanitizeOptionalText(body.alternate_contact_person as string) ?? undefined : undefined,
    alternateContactPhone: body.alternate_contact_phone ? normalizeUgandaPhone(body.alternate_contact_phone as string) : undefined,
    pickupNotes: body.pickup_notes ? sanitizeOptionalText(body.pickup_notes as string) ?? undefined : undefined,
    submissionIp: ip,
  };
}

/**
 * Send through the outbox, but answer the public form within 2.5s. A slower
 * send carries on after the response; its outbox row records how it ended.
 * Resolves "timeout" when the cap is hit, null when the row could not be
 * written.
 */
async function sendWithin(input: SendMessageInput, label: string): Promise<SendMessageResult | "timeout" | null> {
  const sending = sendMessage(input).catch((err) => {
    console.error(`[RepairRequest] ${label} send failed:`, err);
    return null;
  });
  return Promise.race([sending, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 2500))]);
}

async function confirmByEmail(
  to: string,
  orgId: string,
  orgName: string,
  requests: Array<{ requestNumber: string; requestId: string; deviceType: string }>,
) {
  // Anyone can type anyone's address, so each gets only a few a day. The
  // request itself is still taken.
  const limit = await checkRateLimit(`repair-confirm-email:${to.toLowerCase()}`, { limit: 3, windowMs: 24 * 60 * 60_000 });
  if (!limit.allowed) return null;
  const contacts = await getDocumentBrandingSettings(orgId).then((branding) => branding.companyContacts, () => "");
  return sendWithin({
    channel: "EMAIL",
    to,
    ...repairRequestConfirmationEmail({ orgName, contacts, requests }),
    type: "REPAIR_REQUEST_CONFIRMATION",
    repairRequestId: requests[0].requestId,
    orgId,
  }, "Confirmation email");
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);

  const ip = clientIpFrom(request.headers);
  const rl = await checkRateLimit(`repair-request:${ip}`, { limit: 5, windowMs: 60 * 60_000 });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many submissions. Please try again later." },
      { status: 429, headers: { ...corsHeaders, ...rateLimitHeaders(rl.retryAfterMs) } },
    );
  }

  try {
    const body = await request.json();

    // ── Honeypot check ──────────────────────────────────────────────────────
    if (typeof body._hp === "string" && body._hp.trim().length > 0) {
      return NextResponse.json(
        { success: true, request_number: `REQ-${Date.now()}`, message: "Your repair request has been submitted successfully. We'll contact you shortly." },
        { headers: corsHeaders }
      );
    }

    const isBatch = Array.isArray(body.devices) && body.devices.length > 0;

    // ── Validation ──────────────────────────────────────────────────────────
    // Size first, so nothing below works through an oversized answer.
    const sizeErrors = repairRequestSizeErrors(body);
    if (sizeErrors.length > 0) {
      return NextResponse.json({ success: false, errors: sizeErrors }, { status: 400, headers: corsHeaders });
    }
    const customerErrors = validateCustomerAndHandover(body);
    const deviceErrors = isBatch
      ? body.devices.flatMap((d: DeviceEntry, i: number) => validateDeviceEntry(d, i))
      : validateSingleDevice(body);

    const errors = [...customerErrors, ...deviceErrors];
    if (errors.length > 0) {
      return NextResponse.json({ success: false, errors }, { status: 400, headers: corsHeaders });
    }

    // ── Rate limiting ────────────────────────────────────────────────────────
    const ip = getClientIp(request);
    const rawPhone = (body.phone || body.customer_phone || "") as string;
    const normalizedPhoneForCheck = normalizeUgandaPhone(rawPhone);
    const deviceCount = isBatch ? body.devices.length : 1;

    // `org_slug` is sent by the /c/[slug] public company page.
    // Default to EIS org for backward-compatible requests from the root page.
    let resolvedOrgId: string = EIS_ORG_ID;
    let resolvedOrgName = "Eagle Info Solutions";
    if (typeof body.org_slug === "string" && body.org_slug.trim()) {
      const org = await prisma.organization.findUnique({
        where: { slug: body.org_slug.trim() },
        select: { id: true, name: true, isActive: true },
      });
      // A named shop that does not exist must not file the request under Eagle.
      if (!org || !org.isActive) {
        return NextResponse.json({ success: false, error: "Shop not found" }, { status: 404, headers: corsHeaders });
      }
      resolvedOrgId = org.id;
      resolvedOrgName = org.name;
    }
    const db = orgDb(resolvedOrgId);
    // A shop that has switched repairs off takes no repair requests.
    if (!(await getOrgModules(resolvedOrgId)).has(OrgModule.JOBS)) {
      return NextResponse.json(
        { success: false, error: "This shop is not taking repair requests online." },
        { status: 403, headers: corsHeaders },
      );
    }

    // A business's own form (/repair/<slug>) carries Cloudflare's robot check
    // once its keys are set (lib/auth/robot-check); until then this passes.
    if (resolvedOrgId !== EIS_ORG_ID && robotCheckOn()) {
      const answer = typeof body.robot_check === "string" ? body.robot_check : null;
      if (!(await robotCheckPassed(answer, ip))) {
        return NextResponse.json(
          { success: false, errors: ["Tick the box to show you are not a robot, then send again."] },
          { status: 400, headers: corsHeaders },
        );
      }
    }
    // However many addresses a flood comes from, one business's Intake takes
    // at most this many requests an hour from the form.
    const perBusiness = await checkRateLimit(`repair-request-org:${resolvedOrgId}`, { limit: REQUESTS_PER_BUSINESS_HOUR, windowMs: 60 * 60_000 });
    if (!perBusiness.allowed) {
      return NextResponse.json(
        { success: false, error: "This shop has had a lot of requests in the last hour. Please try again later, or call the shop." },
        { status: 429, headers: { ...corsHeaders, ...rateLimitHeaders(perBusiness.retryAfterMs) } },
      );
    }

    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);

    const phoneCount = await db.repairRequest.count({
      where: { phone: normalizedPhoneForCheck, createdAt: { gte: oneDayAgo } },
    });
    if (phoneCount + deviceCount > 5) {
      return NextResponse.json(
        { success: false, error: `Too many requests from this number. Please wait 24 hours before submitting again, or call ${resolvedOrgId === EIS_ORG_ID ? "us directly on +256 772 006 344" : "the shop directly"}.` },
        { status: 429, headers: corsHeaders }
      );
    }

    if (ip !== "unknown") {
      const ipCount = await db.repairRequest.count({
        where: { submissionIp: ip, createdAt: { gte: oneHourAgo } },
      });
      if (ipCount + deviceCount > 10) {
        return NextResponse.json(
          { success: false, error: "Too many requests from your network. Please try again later." },
          { status: 429, headers: corsHeaders }
        );
      }
    }

    // ── Validate device types ────────────────────────────────────────────────
    const handoverMethod = ((body.handover_method as string) || "SELF_DROPOFF").toUpperCase();
    if (!ALLOWED_HANDOVER_METHODS.includes(handoverMethod)) {
      return NextResponse.json({ success: false, errors: ["Invalid handover_method"] }, { status: 400, headers: corsHeaders });
    }

    // ── Create repair request(s) ─────────────────────────────────────────────
    const shared = buildSharedFields(body, ip);
    const results: Array<{ requestNumber: string; requestId: string; brand: string; deviceType: string; problemDescription: string }> = [];

    if (isBatch) {
      for (const device of body.devices as DeviceEntry[]) {
        const dt = device.device_type.toUpperCase();
        const result = await createRepairRequest({
          ...shared,
          deviceType: dt,
          brand: sanitizeText(device.brand),
          model: device.model ? sanitizeOptionalText(device.model) ?? undefined : undefined,
          problemDescription: sanitizeText(device.problem_description),
          orgId: resolvedOrgId,
        });
        if (!result.success || !result.requestId || !result.requestNumber) {
          return NextResponse.json(
            { success: false, error: result.error || "Failed to create one or more requests" },
            { status: 500, headers: corsHeaders }
          );
        }
        results.push({ requestNumber: result.requestNumber, requestId: result.requestId, brand: device.brand, deviceType: dt, problemDescription: sanitizeText(device.problem_description) });
      }
    } else {
      const dt = (body.device_type as string).toUpperCase();
      if (!ALLOWED_DEVICE_TYPES.includes(dt)) {
        return NextResponse.json({ success: false, errors: ["Invalid device_type"] }, { status: 400, headers: corsHeaders });
      }
      const result = await createRepairRequest({
        ...shared,
        deviceType: dt,
        brand: sanitizeText((body.brand as string) || (body.device_brand as string) || ""),
        model: sanitizeOptionalText((body.model as string) || (body.device_model as string)) ?? undefined,
        problemDescription: sanitizeText((body.problem_description as string) || (body.issue_description as string) || ""),
        orgId: resolvedOrgId,
      });
      if (!result.success || !result.requestId || !result.requestNumber) {
        return NextResponse.json(
          { success: false, error: result.error || "Failed to create request" },
          { status: 500, headers: corsHeaders }
        );
      }
      results.push({ requestNumber: result.requestNumber, requestId: result.requestId, brand: (body.brand || body.device_brand) as string, deviceType: dt, problemDescription: sanitizeText((body.problem_description as string) || (body.issue_description as string) || "") });
    }

    // ── Confirmation (one message for all devices) ───────────────────────────
    // By WhatsApp, and by email too when the customer gave an address. Sent
    // side by side, so the second does not keep the customer waiting longer.
    const emailConfirmation = shared.email ? confirmByEmail(shared.email, resolvedOrgId, resolvedOrgName, results).catch(() => null) : null;
    const whatsappMessage = repairRequestConfirmationText({ orgName: resolvedOrgName, requests: results });

    let confirmation: "queued" | "sent" | "skipped" = "skipped";
    let outboxId: string | undefined;

    const whatsappResult = await sendWithin({
      channel: "WHATSAPP",
      to: shared.phone,
      body: whatsappMessage,
      type: "REPAIR_REQUEST_CONFIRMATION",
      repairRequestId: results[0].requestId,
      provider: "meta",
      orgId: resolvedOrgId,
    }, "WhatsApp");

    await emailConfirmation;

    // "queued" means the confirmation is in the outbox, whether or not it has
    // been delivered yet; the outbox row says how delivery went.
    if (whatsappResult) {
      confirmation = "queued";
      if (whatsappResult !== "timeout") outboxId = whatsappResult.outboxId;
    }

    // ── Email alert for staff ────────────────────────────────────────────────
    // Eagle's go to its own inbox; another business's go to its administrators.
    const alertTo = resolvedOrgId === EIS_ORG_ID
      ? [process.env.REPAIR_REQUEST_ALERT_EMAIL].filter((to): to is string => Boolean(to))
      : await requestAlertRecipients(resolvedOrgId);
    if (alertTo.length > 0) {
      const subject = isBatch
        ? `New Batch Repair Request — ${results.length} devices (${results.map((r) => r.requestNumber).join(", ")})`
        : `New Repair Request ${results[0].requestNumber}`;

      const deviceDetails = results
        .map((r) => `  ${r.requestNumber}: ${r.brand} ${r.deviceType.replace(/_/g, " ")}\n    Problem: ${r.problemDescription}`)
        .join("\n");

      const details = [
        `Name: ${shared.customerName}`,
        `Phone: ${shared.phone}`,
        `Email: ${shared.email || ""}`,
        `Handover: ${shared.handoverMethod}`,
        "",
        isBatch ? `Devices (${results.length}):` : "Device:",
        deviceDetails,
      ].join("\n");

      // One email each, so no administrator sees another's address.
      await Promise.all(alertTo.map((to) => sendWithin({
        channel: "EMAIL",
        to,
        subject,
        body: details,
        type: "REPAIR_REQUEST_EMAIL_ALERT",
        // For batch, omit repairRequestId so deliverEmail uses the plain-text body
        // which already lists all devices. Single device gets the rich HTML template.
        repairRequestId: isBatch ? undefined : results[0].requestId,
        orgId: resolvedOrgId,
      }, "Email")));
    }

    // ── Bell notifications for ADMIN/MANAGER ────────────────────────────────
    for (const r of results) {
      notifyRepairRequestReceived({
        orgId: resolvedOrgId,
        requestNumber: r.requestNumber,
        clientName: String(body.customer_name ?? "Customer"),
        deviceLabel: `${r.brand} (${r.deviceType.replace(/_/g, " ")})`,
      }).catch(() => {});
    }

    // ── Response ─────────────────────────────────────────────────────────────
    const responseBase = {
      success: true,
      message: isBatch
        ? `Your ${results.length} repair requests have been submitted. We'll contact you shortly.`
        : "Your repair request has been submitted successfully. We'll contact you shortly.",
      confirmation,
      ...(outboxId ? { outbox_id: outboxId } : {}),
    };

    if (isBatch) {
      return NextResponse.json({
        ...responseBase,
        request_numbers: results.map((r) => r.requestNumber),
        devices: results.map((r) => ({ request_number: r.requestNumber, brand: r.brand, device_type: r.deviceType })),
      }, { headers: corsHeaders });
    }

    return NextResponse.json({
      ...responseBase,
      request_number: results[0].requestNumber,
      // Lets this visitor add their photos (app/api/repair-requests/photos).
      photo_token: requestPhotoToken(results[0].requestId),
    }, { headers: corsHeaders });

  } catch (error) {
    console.error("[RepairRequestAPI] Error:", error);
    return NextResponse.json(
      { success: false, error: "We could not save your request. Please try again, or call the shop." },
      { status: 500, headers: corsHeaders }
    );
  }
}
