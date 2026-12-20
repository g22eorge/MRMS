"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { createJobAction } from "@/app/(app)/jobs/new/actions";

import { FILE_INPUT_CLASS } from "@/components/ui/form-field";
import { clientDisplayName } from "@/lib/client-name";
import { formatEATDateTime } from "@/lib/date-eat";
import { DEVICE_TYPES, SERVICE_LABEL, SERVICE_TYPES } from "@/lib/jobs/intake-options";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { ISSUE_TOO_SHORT, MAX_DEVICES, SAME_SERIAL, clientProblems, issueTooShort, receivedDateProblem, repeatsSerial, wouldRename } from "@/lib/jobs/intake-rules";
import { MAX_BYTES } from "@/lib/upload-limits";
import { shrinkPhoto } from "@/lib/photos/shrink";
import type { IntakeField } from "@/lib/trades/templates";
import { intakeAnswerRows, prefillKeptAnswers } from "@/lib/trades/intake";

const steps = ["Client", "Device", "Issue", "Review"] as const;

type DeviceDraft = {
  deviceType: string;
  brand: string;
  model: string;
  serialOrImei: string;
  accessories: string;
  physicalNotes: string;
  serviceType: "HARDWARE" | "SOFTWARE" | "BOTH";
  softwareOsInstall: boolean;
  softwareDriversUpdates: boolean;
  softwareDataBackupRestore: boolean;
  softwareAccountSetup: boolean;
  softwarePerformanceTune: boolean;
  softwareThirdPartyApps: boolean;
  softwareRequestedNotes: string;
  softwareLicenseAttested: boolean;
  softwareInstallerSource:
    | ""
    | "CLIENT_PROVIDED_INSTALLER"
    | "CLIENT_ACCOUNT_LOGIN"
    | "COMPANY_LICENSE"
    | "OPEN_SOURCE"
    | "OTHER";
  softwareInstallerSourceNote: string;
  issueDescription: string;
  /** Answers to the trade's intake questions (lib/trades); empty for repair. */
  details: Record<string, string>;
};

/**
 * A business with a trade other than repair books in its own kind of item
 * (lib/trades): its intake questions take the device fields' place. The
 * answers are sent as intakeDetails, and the device fields are filled from
 * them so the job keeps a name and, where the trade has one, an identifier.
 */
export type IntakeTrade = {
  item: string;
  items: string;
  fields: readonly IntakeField[];
  /** The field that identifies the item, saved as its serial (a plate number). */
  identifierField?: string;
};

const capitalise = (word: string) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word);

function TradeItemFields({
  trade,
  details,
  errors,
  onChange,
  onBlur,
}: {
  trade: IntakeTrade;
  details: Record<string, string>;
  errors: Record<string, string | undefined>;
  onChange: (key: string, value: string) => void;
  onBlur: (key: string) => void;
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {trade.fields.map((field) => {
        const value = details[field.key] ?? "";
        const error = errors[field.key];
        const cls = error ? inputErrCls : inputCls;
        const label = (
          <span className={labelCls}>
            {field.label} {field.required ? <span aria-hidden="true">*</span> : null}
          </span>
        );
        if (field.type === "select" || field.type === "yesno") {
          const options = field.type === "yesno" ? ["Yes", "No"] : field.options ?? [];
          return (
            <label key={field.key} className="block">
              {label}
              <select aria-label={field.label} value={value} onChange={(e) => onChange(field.key, e.target.value)} onBlur={() => onBlur(field.key)} aria-invalid={Boolean(error)} className={cls}>
                <option value="">Choose</option>
                {options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              <FieldError msg={error} />
            </label>
          );
        }
        return (
          <label key={field.key} className="block">
            {label}
            <input
              aria-label={field.label}
              type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
              inputMode={field.type === "number" ? "decimal" : undefined}
              value={value}
              onChange={(e) => onChange(field.key, e.target.value)}
              onBlur={() => onBlur(field.key)}
              aria-invalid={Boolean(error)}
              className={cls}
            />
            <FieldError msg={error} />
          </label>
        );
      })}
    </div>
  );
}

function blankDevice(): DeviceDraft {
  return {
    deviceType: "",
    brand: "",
    model: "",
    serialOrImei: "",
    accessories: "",
    physicalNotes: "",
    serviceType: "HARDWARE",
    softwareOsInstall: false,
    softwareDriversUpdates: false,
    softwareDataBackupRestore: false,
    softwareAccountSetup: false,
    softwarePerformanceTune: false,
    softwareThirdPartyApps: false,
    softwareRequestedNotes: "",
    softwareLicenseAttested: false,
    softwareInstallerSource: "",
    softwareInstallerSourceNote: "",
    issueDescription: "",
    details: {},
  };
}

const inputCls =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/60 focus:ring-2 focus:ring-[var(--accent)]/20 placeholder:text-[var(--ink-muted)]";
const inputErrCls =
  "w-full rounded-lg border border-red-400 bg-red-50/30 px-3 py-2 text-sm text-[var(--ink)] outline-none transition focus:border-red-400 focus:ring-2 focus:ring-red-300/20 placeholder:text-[var(--ink-muted)]";


const labelCls = "mb-1 block text-xs font-medium text-[var(--ink-muted)]";

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="mt-0.5 text-xs text-red-600 dark:text-red-400">{msg}</p>;
}

type FoundClient = PresetClient;

export type PresetClient = {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  organization: string | null;
  /** Answers kept from earlier jobs (lib/trades/intake), as stored. */
  tradeDetails?: unknown;
};

/**
 * `presetClient` arrives when the repair is started from a client or a job that
 * already names the customer. Step 0 asks nothing else — it is purely
 * identification — so with a known client it has nothing left to ask and the
 * stepper opens on Device Info instead. This is a data-integrity measure as
 * much as a convenience: made to search again, staff who do not find the
 * record simply retype it, and a second client appears for the same person,
 * splitting their job history, statement and receivables.
 *
 * The client stays changeable. People do start from the wrong page, so the
 * banner keeps an escape back to step 0 rather than locking the choice in.
 */
export function NewJobStepper({
  receivedByName,
  presetClient = null,
  trade = null,
  repeatAnswers = null,
}: {
  receivedByName: string;
  presetClient?: PresetClient | null;
  /** The business's trade intake (lib/trades); null for repair. */
  trade?: IntakeTrade | null;
  /** A repeat order: the earlier job's answers, dates left out. */
  repeatAnswers?: Record<string, string> | null;
}) {
  const itemWord = trade ? capitalise(trade.item) : "Device";
  const stepNames = trade ? steps.map((s) => (s === "Device" ? itemWord : s === "Issue" ? "Instructions" : s)) : steps;
  const [step, setStep] = useState(presetClient ? 1 : 0);
  const [clientPreselected, setClientPreselected] = useState(Boolean(presetClient));
  const [form, setForm] = useState({
    fullName: presetClient?.fullName ?? "",
    phone: presetClient?.phone ?? "",
    email: presetClient?.email ?? "",
    organization: presetClient?.organization ?? "",
    receivedAt: "",
  });
  const [devices, setDevices] = useState<DeviceDraft[]>([blankDevice()]);
  // Kept here, not in the file boxes: those leave the page with their step, and
  // take whatever was chosen in them along.
  const [photos, setPhotos] = useState<File[][]>([[]]);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState<"" | "job" | "photos">("");
  // The number last looked up, and whose it is.
  const lookedUp = useRef<{ phone: string; client: FoundClient | null } | null>(
    presetClient ? { phone: presetClient.phone, client: presetClient } : null,
  );
  const typedPhone = useRef(presetClient?.phone ?? "");
  const [checkedPhone, setCheckedPhone] = useState(presetClient?.phone ?? "");
  // The client whose name the person chose to change.
  const [renameClientId, setRenameClientId] = useState("");
  // Counts refused presses of Next, so each one brings the first gap into view.
  const [refusals, setRefusals] = useState(0);
  const [moving, setMoving] = useState(false);
  const [existingClient, setExistingClient] = useState<FoundClient | null>(presetClient);
  const [clientLookupQuery, setClientLookupQuery] = useState("");
  const [clientLookupResults, setClientLookupResults] = useState<
    Array<{ id: string; fullName: string; phone: string; email: string | null; organization: string | null }>
  >([]);
  const [clientLookupLoading, setClientLookupLoading] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>(
    presetClient ? { fullName: true, phone: true } : {},
  );

  const receivedBy = useMemo(() => receivedByName, [receivedByName]);

  const touch = (key: string) => setTouched((prev) => ({ ...prev, [key]: true }));
  const isTouched = (key: string) => touched[key] ?? false;

  // A client already on record is shown, not edited: intake never changes
  // their stored details (design review AA4b). Renaming is the one exception,
  // and only when someone says this number's owner has a new name.
  const pickedClient =
    existingClient && renameClientId !== existingClient.id && !wouldRename(existingClient, form) ? existingClient : null;
  // A client on record is not edited here, so their saved email is not judged.
  const problems = clientProblems(pickedClient ? { ...form, email: "" } : form, Boolean(existingClient));
  // A number is judged once it has been looked up: an old record may hold one
  // that cannot be dialled, and that client is still welcome back.
  const clientErrors = {
    fullName: isTouched("fullName") ? problems.fullName : undefined,
    phone: isTouched("phone") && (!form.phone.trim() || checkedPhone === form.phone.trim()) ? problems.phone : undefined,
    email: isTouched("email") ? problems.email : undefined,
  };
  const nameClash = Boolean(
    existingClient && form.fullName.trim() && renameClientId !== existingClient.id && wouldRename(existingClient, form),
  );
  const receivedAtError = receivedDateProblem(form.receivedAt);
  function clearClient() {
    setForm((prev) => ({ ...prev, fullName: "", phone: "", email: "", organization: "" }));
    typedPhone.current = "";
    lookedUp.current = null;
    setCheckedPhone("");
    setRenameClientId("");
    setExistingClient(null);
    setClientPreselected(false);
  }

  /** A trade's required intake questions left empty, by field. */
  function tradeErrors(device: DeviceDraft, idx: number): Record<string, string | undefined> {
    if (!trade) return {};
    return Object.fromEntries(
      trade.fields.map((f) => [
        f.key,
        f.required && isTouched(`d${idx}_f_${f.key}`) && !(device.details[f.key] ?? "").trim() ? `${f.label} is required` : undefined,
      ]),
    );
  }

  function deviceErrors(device: DeviceDraft, idx: number) {
    return {
      deviceType: isTouched(`d${idx}_deviceType`) && !device.deviceType ? "Device type is required" : undefined,
      brand: isTouched(`d${idx}_brand`) && !device.brand.trim() ? "Brand is required" : undefined,
      model: isTouched(`d${idx}_model`) && !device.model.trim() ? "Model is required" : undefined,
      issueDescription: isTouched(`d${idx}_issue`) && issueTooShort(device.issueDescription) ? ISSUE_TOO_SHORT : undefined,
      serial: repeatsSerial(devices.map((d) => d.serialOrImei), idx) ? SAME_SERIAL : undefined,
      license: isTouched(`d${idx}_license`) && device.serviceType !== "HARDWARE" && !device.softwareLicenseAttested
        ? "Ask the client, then tick this." : undefined,
    };
  }

  async function findClient(phone: string): Promise<FoundClient | null> {
    const wanted = phone.trim();
    if (!wanted) return null;
    if (lookedUp.current?.phone === wanted) return lookedUp.current.client;
    let found: FoundClient | null = null;
    try {
      const res = await fetch(`/api/clients/search?phone=${encodeURIComponent(wanted)}`, { signal: AbortSignal.timeout(6000) });
      if (res.ok) {
        found = ((await res.json()) as { client?: FoundClient | null }).client ?? null;
        lookedUp.current = { phone: wanted, client: found };
      }
    } catch {
      // No answer: the server looks again before it saves anything.
    }
    // The number may have been changed while this was on its way.
    if (typedPhone.current.trim() === wanted) {
      setExistingClient(found);
      setCheckedPhone(wanted);
      if (found && !wouldRename(found, form)) selectClient(found);
    }
    return found;
  }

  /** Marks the step's boxes as looked at, and says whether it is complete. */
  async function stepIsReady(which: number): Promise<boolean> {
    const keys: string[] =
      which === 0 ? ["fullName", "phone", "email"]
      : which === 1 && trade ? devices.flatMap((_, idx) => trade.fields.filter((f) => f.required).map((f) => `d${idx}_f_${f.key}`))
      : which === 1 ? devices.flatMap((_, idx) => [`d${idx}_deviceType`, `d${idx}_brand`, `d${idx}_model`, `d${idx}_license`])
      : devices.map((_, idx) => `d${idx}_issue`);
    setTouched((prev) => ({ ...prev, ...Object.fromEntries(keys.map((key) => [key, true])) }));

    if (which === 0) {
      const found = await findClient(form.phone);
      const onRecord = found && renameClientId !== found.id && !wouldRename(found, form);
      if (Object.keys(clientProblems(onRecord ? { ...form, email: "" } : form, Boolean(found))).length > 0) return false;
      return !(found && renameClientId !== found.id && wouldRename(found, form));
    }
    if (which === 1 && trade) {
      return devices.every((d, idx) =>
        !repeatsSerial(devices.map((each) => each.serialOrImei), idx) &&
        trade.fields.every((f) => !f.required || (d.details[f.key] ?? "").trim()));
    }
    if (which === 1) {
      return devices.every((d, idx) =>
        !repeatsSerial(devices.map((each) => each.serialOrImei), idx) &&
        d.deviceType && d.brand.trim() && d.model.trim() && (d.serviceType === "HARDWARE" || d.softwareLicenseAttested));
    }
    return !devices.some((d) => issueTooShort(d.issueDescription)) && !receivedDateProblem(form.receivedAt);
  }

  /** Back goes anywhere; forward stops at the first step with something missing. */
  async function goTo(target: number): Promise<void> {
    // From the first step, not this one: a repair started from a client opens
    // on the second, and what that client's record lacks must not wait for the end.
    setMoving(true);
    try {
      for (let at = 0; at < target; at += 1) {
        if (!(await stepIsReady(at))) {
          setStep(at);
          setRefusals((n) => n + 1);
          return;
        }
      }
      setStep(target);
    } finally {
      setMoving(false);
    }
  }

  useEffect(() => {
    if (refusals === 0) return;
    const gap = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-intake-gap]');
    gap?.scrollIntoView({ block: "center", behavior: "instant" });
    if (gap?.matches("input, select, textarea")) gap.focus({ preventScroll: true });
  }, [refusals]);

  // A new step starts at its top, not where the last one was scrolled to.
  useEffect(() => {
    const top = formRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) formRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [step]);

  const onInput = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (name === "fullName" || name === "organization" || name === "phone") setRenameClientId("");
    if (name === "phone") {
      typedPhone.current = value;
      if (lookedUp.current?.phone !== value.trim()) setExistingClient(null);
      else setExistingClient(lookedUp.current.client);
    }
  };

  useEffect(() => {
    const q = clientLookupQuery.trim();
    if (q.length < 2) {
      setClientLookupResults([]);
      setClientLookupLoading(false);
      return;
    }

    let cancelled = false;
    setClientLookupLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/clients/lookup?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setClientLookupResults(Array.isArray(data.clients) ? data.clients : []);
      } finally {
        if (!cancelled) setClientLookupLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [clientLookupQuery]);

  function selectClient(client: FoundClient) {
    setForm((prev) => ({
      ...prev,
      fullName: client.fullName,
      phone: client.phone,
      email: client.email ?? "",
      organization: client.organization ?? "",
    }));
    typedPhone.current = client.phone;
    lookedUp.current = { phone: client.phone.trim(), client };
    setCheckedPhone(client.phone.trim());
    setRenameClientId("");
    setExistingClient(client);
    setClientLookupQuery("");
    setClientLookupResults([]);
    setTouched((prev) => ({ ...prev, fullName: true, phone: true }));
  }

  function addPhotos(index: number, chosen: FileList | null) {
    const files = Array.from(chosen ?? []);
    const tooBig = files.filter((file) => file.size > MAX_BYTES);
    if (tooBig.length) toast.error(`Too large, each photo must be 15 MB or smaller: ${tooBig.map((f) => f.name).join(", ")}`);
    const fits = files.filter((file) => file.size <= MAX_BYTES);
    setPhotos((prev) => devices.map((_, i) => (i === index ? [...(prev[i] ?? []), ...fits] : prev[i] ?? [])));
  }

  /**
   * A trade intake answer. The device fields follow from the answers: the
   * item's kind as the brand, the first required answer as its model, and the
   * identifying answer (a plate number) as its serial.
   */
  const withDetails = (device: DeviceDraft, details: Record<string, string>): DeviceDraft => {
    if (!trade) return device;
    const first = trade.fields.find((f) => f.required);
    return {
      ...device,
      details,
      deviceType: "OTHER",
      brand: itemWord,
      model: (first ? details[first.key] ?? "" : "").trim() || itemWord,
      serialOrImei: trade.identifierField ? (details[trade.identifierField] ?? "").trim() : "",
    };
  };

  const onDetailInput = (index: number, key: string, value: string) => {
    if (!trade) return;
    setDevices((prev) => {
      const next = [...prev];
      next[index] = withDetails(next[index], { ...next[index].details, [key]: value });
      return next;
    });
  };

  // A returning client brings their kept answers (a tailor's measurements, a
  // garage's vehicle) into the questions still empty.
  const keptFrom = trade ? existingClient?.tradeDetails : undefined;
  // A repeat order starts from the earlier job's answers (dates left out).
  useEffect(() => {
    if (!trade || !repeatAnswers) return;
    setDevices((prev) => prev.map((d, i) => (i === 0 ? withDetails(d, { ...repeatAnswers, ...d.details }) : d)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  useEffect(() => {
    if (!trade || !keptFrom) return;
    setDevices((prev) => prev.map((d) => withDetails(d, prefillKeptAnswers(trade.fields, d.details, keptFrom))));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the client changes
  }, [keptFrom]);

  const onDeviceInput = (index: number, field: keyof DeviceDraft, value: string) => {
    setDevices((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const onDeviceToggle = (index: number, field: keyof DeviceDraft, checked: boolean) => {
    setDevices((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: checked };
      return next;
    });
  };

  const softwareOptions = [
    ["softwareOsInstall", "OS install / reinstall"],
    ["softwareDriversUpdates", "Drivers + updates"],
    ["softwareDataBackupRestore", "Backup / restore"],
    ["softwareAccountSetup", "Account setup"],
    ["softwarePerformanceTune", "Performance tune"],
    ["softwareThirdPartyApps", "Third-party apps (client-licensed)"],
  ] as const satisfies ReadonlyArray<readonly [
    | "softwareOsInstall"
    | "softwareDriversUpdates"
    | "softwareDataBackupRestore"
    | "softwareAccountSetup"
    | "softwarePerformanceTune"
    | "softwareThirdPartyApps",
    string,
  ]>;

  async function createJob() {
    if (busy) return;
    setBusy("job");
    const data = new FormData();
    for (const [key, value] of Object.entries(form)) data.set(key, value);
    // Nothing of a client on record is sent to be saved.
    if (pickedClient) { data.set("email", ""); data.set("organization", ""); }
    // The moment, not the wall clock: the server's clock is Kampala's, and the
    // person booking in may be elsewhere.
    if (form.receivedAt) data.set("receivedAt", new Date(form.receivedAt).toISOString());
    data.set("clientId", existingClient?.id ?? "");
    data.set("renameClientId", renameClientId);
    data.set("devicesJson", JSON.stringify(devices));

    let created: string[];
    try {
      const result = await createJobAction({ error: null }, data);
      if (!result.created) {
        toast.error(result.error ?? "The job was not created. Try again.");
        setBusy("");
        return;
      }
      created = result.created;
    } catch {
      // The answer was lost, which does not say whether the job was saved.
      toast.error("No answer from the server. Look in Jobs before trying again.");
      setBusy("");
      return;
    }

    // The jobs come back in the order of the devices. One photo at a time: a
    // phone photo is large, and one that fails does not take the rest with it.
    const total = photos.reduce((sum, list) => sum + list.length, 0);
    if (total > 0) {
      setBusy("photos");
      let lost = 0;
      let reason = "";
      for (const [idx, jobId] of created.entries()) {
        for (const file of photos[idx] ?? []) {
          const upload = new FormData();
          upload.set("jobId", jobId);
          upload.set("label", "before");
          // Small on the phone first, so the server does not resize it (owner, 2026-12-20).
          upload.set("files", await shrinkPhoto(file));
          const refused = await fetch("/api/upload", { method: "POST", body: upload })
            .then(async (res) => (res.ok ? null : ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Upload failed."))
            .catch(() => "No connection.");
          if (refused) {
            lost += 1;
            reason = refused;
          }
        }
      }
      if (lost > 0) {
        toast.error(`Job created, but ${lost} of ${total} photo${total === 1 ? "" : "s"} not saved. ${reason}`, { duration: 15000 });
      }
    }
    router.push(created.length === 1 ? `/jobs/${created[0]}` : "/jobs");
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (step === steps.length - 1) await createJob();
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="scroll-mt-20 space-y-4">
      {/* Mobile: slim progress dots strip */}
      <div className="lg:hidden flex items-start px-1">
        {stepNames.map((label, idx) => (
          <div key={label} className={`flex items-start ${idx < steps.length - 1 ? "flex-1" : ""}`}>
            <button type="button" onClick={() => { if (idx < step) setStep(idx); }} className="flex flex-col items-center" style={{ minWidth: 52 }}>
              <div className={`h-2.5 w-2.5 rounded-full ring-2 ring-offset-1 ring-offset-[var(--bg)] transition-colors ${
                idx < step ? "bg-emerald-500 ring-emerald-500/50"
                : idx === step ? "bg-[var(--accent)] ring-[var(--accent)]/50"
                : "bg-[var(--panel-strong)] ring-[var(--line)]"
              }`} />
              <p className={`mt-1 text-center text-[0.8125rem] font-bold leading-none ${
                idx === step ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"
              }`}>{label}</p>
            </button>
            {idx < steps.length - 1 && (
              <div className={`mt-[4px] h-px flex-1 mx-0.5 ${idx < step ? "bg-emerald-500" : "bg-[var(--line)]"}`} />
            )}
          </div>
        ))}
      </div>

      {/* Desktop: pill tabs */}
      <div className="hidden lg:flex gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {stepNames.map((label, idx) => (
          <button
            key={label}
            type="button"
            disabled={moving || Boolean(busy)}
            onClick={() => void goTo(idx)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-[0.8125rem] font-medium transition sm:py-2 sm:text-sm ${
              idx === step
                ? "bg-[var(--accent)] text-white"
                : idx < step
                  ? "bg-[var(--accent)]/15 text-[var(--accent)]"
                  : "bg-[var(--panel-strong)] text-[var(--ink-muted)]"
            }`}
          >
            {idx + 1}. {label}
          </button>
        ))}
      </div>

      {clientPreselected && step !== 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent)]/10 px-3 py-2">
          <p className="text-[0.8125rem] text-[var(--ink)]">
            {trade ? "New job for" : "New repair for"} <span className="font-bold">{form.fullName}</span>
            {form.phone ? <span className="text-[var(--ink-muted)]"> · {form.phone}</span> : null}
          </p>
          <button
            type="button"
            onClick={() => { setClientPreselected(false); setStep(0); }}
            className="rounded-md border border-[var(--line)] px-2.5 py-1 text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
          >
            Change client
          </button>
        </div>
      ) : null}

      {/* Step 0 — Client */}
      {step === 0 ? (
        <section className="grid gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 md:grid-cols-2">
          {pickedClient ? (
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2.5 md:col-span-2">
              <dl className="grid min-w-0 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-[var(--ink-muted)]">Client</dt><dd className="font-semibold text-[var(--ink)]">{clientDisplayName(pickedClient)}</dd></div>
                <div><dt className="text-xs text-[var(--ink-muted)]">Phone</dt><dd className="text-[var(--ink)]">{pickedClient.phone}</dd></div>
                {pickedClient.email ? <div><dt className="text-xs text-[var(--ink-muted)]">Email</dt><dd className="break-all text-[var(--ink)]">{pickedClient.email}</dd></div> : null}
                {pickedClient.organization ? <div><dt className="text-xs text-[var(--ink-muted)]">Company</dt><dd className="text-[var(--ink)]">{pickedClient.organization}</dd></div> : null}
              </dl>
              <button type="button" onClick={clearClient} className="btn-premium-secondary shrink-0 rounded-lg px-3 py-1.5 text-[0.8125rem]">
                Change
              </button>
            </div>
          ) : (
            <>
          <div className="md:col-span-2">
            <label htmlFor="client-lookup" className={labelCls}>Find a client</label>
            <div className="relative">
              <input
                value={clientLookupQuery}
                onChange={(e) => setClientLookupQuery(e.target.value)}
                id="client-lookup"
                placeholder="Name, phone or company"
                className={inputCls}
              />
              {clientLookupLoading ? (
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--ink-muted)]">Searching…</span>
              ) : null}
            </div>
            {clientLookupResults.length > 0 ? (
              <div className="mt-2 overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--panel-strong)]">
                {clientLookupResults.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectClient(c)}
                    className="flex w-full items-start justify-between gap-3 border-b border-[var(--line)] px-3 py-2 text-left text-sm last:border-b-0 hover:bg-[var(--panel)]"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-[var(--ink)]">{clientDisplayName(c)}</span>
                      <span className="block truncate text-xs text-[var(--ink-muted)]">{c.phone}{c.organization ? ` · ${c.organization}` : ""}</span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-[var(--accent)]">Use</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <p className="text-xs font-semibold text-[var(--ink-muted)] md:col-span-2">Or a new client</p>
          <label className="block">
            <span className={labelCls}>Full name <span aria-hidden="true">*</span></span>
            <input
              name="fullName"
              value={form.fullName}
              onChange={onInput}
              onBlur={() => touch("fullName")}
              aria-invalid={Boolean(clientErrors.fullName)}
              className={clientErrors.fullName ? inputErrCls : inputCls}
            />
            <FieldError msg={clientErrors.fullName} />
          </label>
          <label className="block">
            <span className={labelCls}>Phone <span aria-hidden="true">*</span></span>
            <input
              name="phone"
              value={form.phone}
              onChange={onInput}
              onBlur={() => { touch("phone"); void findClient(form.phone); }}
              inputMode="tel"
              aria-invalid={Boolean(clientErrors.phone)}
              className={clientErrors.phone ? inputErrCls : inputCls}
            />
            <FieldError msg={clientErrors.phone} />
          </label>
          <label className="block">
            <span className={labelCls}>Email</span>
            <input name="email" inputMode="email" value={form.email} onChange={onInput} onBlur={() => touch("email")} aria-invalid={Boolean(clientErrors.email)} className={clientErrors.email ? inputErrCls : inputCls} />
            <FieldError msg={clientErrors.email} />
          </label>
          <label className="block">
            <span className={labelCls}>Company or organisation</span>
            <input name="organization" value={form.organization} onChange={onInput} className={inputCls} />
          </label>
          {existingClient && nameClash ? (
            <div role="alert" data-intake-gap className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[0.8125rem] text-[var(--ink)] md:col-span-2">
              <p>This number belongs to <strong>{clientDisplayName(existingClient)}</strong>. {trade ? "Who is this job for?" : "Who is this repair for?"}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => selectClient(existingClient)} className="btn-premium rounded-lg px-3 py-1.5 text-[0.8125rem]">
                  {existingClient.fullName}
                </button>
                <button type="button" onClick={() => setRenameClientId(existingClient.id)} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem]">
                  Same client, change the name
                </button>
              </div>
            </div>
          ) : null}
            </>
          )}
        </section>
      ) : null}

      {/* Step 1 — Device */}
      {step === 1 ? (
        <section className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--ink)]">{trade ? capitalise(trade.items) : "Devices"}</p>
            <button
              type="button"
              disabled={devices.length >= MAX_DEVICES}
              onClick={() => { setDevices((prev) => [...prev, trade && keptFrom ? withDetails(blankDevice(), prefillKeptAnswers(trade.fields, {}, keptFrom)) : blankDevice()]); setPhotos((prev) => [...prev, []]); }}
              className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem]"
            >
              Add another {trade ? trade.item : "device"}
            </button>
          </div>

          <div className="grid gap-3">
            {devices.map((device, idx) => {
              const errs = deviceErrors(device, idx);
              return (
                <div key={idx} className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-[var(--ink-muted)]">{itemWord} {idx + 1}</p>
                    <button
                      type="button"
                      disabled={devices.length === 1}
                      onClick={() => { setDevices((prev) => prev.filter((_, i) => i !== idx)); setPhotos((prev) => prev.filter((_, i) => i !== idx)); }}
                      className="text-xs text-[var(--ink-muted)] transition hover:text-red-500 disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>

                  {trade ? (
                    <TradeItemFields trade={trade} details={device.details} errors={tradeErrors(device, idx)} onChange={(key, value) => onDetailInput(idx, key, value)} onBlur={(key) => touch(`d${idx}_f_${key}`)} />
                  ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="block">
                      <span className={labelCls}>Device type <span aria-hidden="true">*</span></span>
                      <select
                        value={device.deviceType}
                        onChange={(e) => onDeviceInput(idx, "deviceType", e.target.value)}
                        onBlur={() => touch(`d${idx}_deviceType`)}
                        aria-label="Device type"
                        required
                        aria-invalid={Boolean(errs.deviceType)}
                        className={errs.deviceType ? inputErrCls : inputCls}
                      >
                        <option value="">Choose</option>
                        {DEVICE_TYPES.map((type) => (
                          <option key={type.value} value={type.value}>{type.label}</option>
                        ))}
                      </select>
                      <FieldError msg={errs.deviceType} />
                    </label>
                    <label className="block">
                      <span className={labelCls}>Brand <span aria-hidden="true">*</span></span>
                      <input
                        value={device.brand}
                        onChange={(e) => onDeviceInput(idx, "brand", e.target.value)}
                        onBlur={() => touch(`d${idx}_brand`)}
                        aria-label="Brand"
                        required
                        aria-invalid={Boolean(errs.brand)}
                        className={errs.brand ? inputErrCls : inputCls}
                      />
                      <FieldError msg={errs.brand} />
                    </label>
                    <label className="block">
                      <span className={labelCls}>Model <span aria-hidden="true">*</span></span>
                      <input
                        value={device.model}
                        onChange={(e) => onDeviceInput(idx, "model", e.target.value)}
                        onBlur={() => touch(`d${idx}_model`)}
                        aria-label="Model"
                        required
                        aria-invalid={Boolean(errs.model)}
                        className={errs.model ? inputErrCls : inputCls}
                      />
                      <FieldError msg={errs.model} />
                    </label>
                    <label className="block">
                      <span className={labelCls}>Serial number or IMEI</span>
                      <input aria-label="Serial number or IMEI" value={device.serialOrImei} onChange={(e) => onDeviceInput(idx, "serialOrImei", e.target.value)} aria-invalid={Boolean(errs.serial)} className={errs.serial ? inputErrCls : inputCls} />
                      <FieldError msg={errs.serial} />
                    </label>
                    <label className="block md:col-span-2">
                      <span className={labelCls}>What came with it (charger, case, SIM)</span>
                      <textarea aria-label="What came with it" value={device.accessories} onChange={(e) => onDeviceInput(idx, "accessories", e.target.value)} className={inputCls} />
                    </label>
                    <label className="block md:col-span-2">
                      <span className={labelCls}>Condition on arrival (scratches, cracks, dents)</span>
                      <textarea aria-label="Condition on arrival" value={device.physicalNotes} onChange={(e) => onDeviceInput(idx, "physicalNotes", e.target.value)} className={inputCls} />
                    </label>

                    {/* Service type */}
                    <div className="md:col-span-2 grid gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3">
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="space-y-1">
                          <label htmlFor={`serviceType_${idx}`} className={labelCls}>Service type</label>
                          <select id={`serviceType_${idx}`}
                            value={device.serviceType}
                            onChange={(e) => onDeviceInput(idx, "serviceType", e.target.value)}
                            className={inputCls}
                          >
                            {SERVICE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                          </select>
                        </div>
                      </div>

                      {device.serviceType !== "HARDWARE" ? (
                        <div className="mt-2 grid gap-3">
                          <div className="grid gap-2 md:grid-cols-2">
                            {softwareOptions.map(([key, label]) => (
                              <label key={key} className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm cursor-pointer hover:border-[var(--accent)]/30">
                                <input
                                  type="checkbox"
                                  checked={device[key]}
                                  onChange={(e) => onDeviceToggle(idx, key, e.target.checked)}
                                />
                                <span>{label}</span>
                              </label>
                            ))}
                          </div>

                          <label className="block">
                            <span className={labelCls}>Software notes</span>
                            <textarea
                              value={device.softwareRequestedNotes}
                              onChange={(e) => onDeviceInput(idx, "softwareRequestedNotes", e.target.value)}
                              className={`min-h-20 ${inputCls}`}
                            />
                          </label>

                          <div className="grid gap-3 md:grid-cols-2">
                            <div className="space-y-1">
                              <label className={labelCls}>Installer source</label>
                              <select aria-label="Installer source"
                                value={device.softwareInstallerSource}
                                onChange={(e) => onDeviceInput(idx, "softwareInstallerSource", e.target.value)}
                                className={inputCls}
                              >
                                <option value="">Select source</option>
                                <option value="CLIENT_PROVIDED_INSTALLER">Client provided installer</option>
                                <option value="CLIENT_ACCOUNT_LOGIN">Client account login</option>
                                <option value="COMPANY_LICENSE">Company licence</option>
                                <option value="OPEN_SOURCE">Open-source</option>
                                <option value="OTHER">Other</option>
                              </select>
                            </div>
                            <div className="space-y-1">
                              <label className={labelCls}>Source note</label>
                              <input aria-label="Source note"
                                value={device.softwareInstallerSourceNote}
                                onChange={(e) => onDeviceInput(idx, "softwareInstallerSourceNote", e.target.value)}
                                placeholder="Optional"
                                className={inputCls}
                              />
                            </div>
                          </div>

                          <label className="flex items-start gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm cursor-pointer hover:border-[var(--accent)]/30">
                            <input
                              type="checkbox"
                              checked={device.softwareLicenseAttested}
                              aria-invalid={Boolean(errs.license)}
                              onChange={(e) => onDeviceToggle(idx, "softwareLicenseAttested", e.target.checked)}
                              className="mt-0.5"
                            />
                            <span>
                              The client has a licence for any paid software they want.
                              {errs.license ? <span className="mt-0.5 block text-xs text-red-600 dark:text-red-400">{errs.license}</span> : null}
                            </span>
                          </label>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Step 2 — Issue + Photos */}
      {step === 2 ? (
        <section className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
          <div className="grid gap-3">
            {devices.map((device, idx) => {
              const errs = deviceErrors(device, idx);
              return (
                <div key={idx} className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3">
                  <p className="mb-2 text-xs font-medium text-[var(--ink-muted)]">{trade ? `Instructions for ${trade.item} ${idx + 1}` : `Issue for device ${idx + 1}`}</p>
                  <label className="block">
                    <span className={labelCls}>{trade ? "What the client wants, in their own words" : "The problem, in the client's own words"} <span aria-hidden="true">*</span></span>
                    <textarea
                      aria-label={trade ? "What the client wants, in their own words" : "The problem, in the client's own words"}
                      value={device.issueDescription}
                      onChange={(e) => onDeviceInput(idx, "issueDescription", e.target.value)}
                      onBlur={() => touch(`d${idx}_issue`)}
                      required
                      aria-invalid={Boolean(errs.issueDescription)}
                      className={`min-h-24 ${errs.issueDescription ? inputErrCls : inputCls}`}
                    />
                    <FieldError msg={errs.issueDescription} />
                  </label>
                  <div className="mt-3">
                    <label htmlFor={`photos_${idx}`} className={labelCls}>{trade ? "Photos" : "Photos before repair"}{devices.length > 1 ? ` (${trade ? trade.item : "device"} ${idx + 1})` : ""}</label>
                    <input id={`photos_${idx}`} onChange={(e) => { addPhotos(idx, e.target.files); e.target.value = ""; }} type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif" multiple className={`w-full ${FILE_INPUT_CLASS}`} />
                    {photos[idx]?.length ? (
                      <ul className="mt-2 space-y-1 text-[0.8125rem] text-[var(--ink)]">
                        {photos[idx].map((file, n) => (
                          <li key={`${file.name}-${n}`} className="flex items-center justify-between gap-2">
                            <span className="min-w-0 truncate">{file.name}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${file.name}`}
                              onClick={() => setPhotos((prev) => prev.map((list, i) => (i === idx ? list.filter((_, m) => m !== n) : list)))}
                              className="shrink-0 text-xs text-[var(--ink-muted)] hover:text-red-500"
                            >
                              Remove
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <label className="block">
            <span className={labelCls}>Received by</span>
            <input value={receivedBy} readOnly className={`${inputCls} bg-[var(--panel-strong)] opacity-70`} />
          </label>
          <label className="block">
            <span className={labelCls}>Received on</span>
            <input name="receivedAt" type="datetime-local" value={form.receivedAt} onChange={onInput} aria-invalid={Boolean(receivedAtError)} className={receivedAtError ? inputErrCls : inputCls} />
            <FieldError msg={receivedAtError} />
          </label>
        </section>
      ) : null}

      {/* Step 3 — Review */}
      {step === 3 ? (
        <section className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
          <div className="grid gap-2 text-sm text-[var(--ink)] md:grid-cols-2">
            <p><span className="font-medium text-[var(--ink-muted)]">Client:</span> {form.fullName || "—"}</p>
            <p><span className="font-medium text-[var(--ink-muted)]">Phone:</span> {form.phone || "—"}</p>
            {form.email ? <p><span className="font-medium text-[var(--ink-muted)]">Email:</span> {form.email}</p> : null}
            {form.organization ? <p><span className="font-medium text-[var(--ink-muted)]">Company:</span> {form.organization}</p> : null}
            <p><span className="font-medium text-[var(--ink-muted)]">Received by:</span> {receivedBy}</p>
            <p><span className="font-medium text-[var(--ink-muted)]">Received on:</span> {form.receivedAt ? formatEATDateTime(new Date(form.receivedAt)) : "Now"}</p>
          </div>
          <div className="mt-3 grid gap-2">
            {devices.map((d, idx) => (
              <div key={idx} className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3">
                <p className="text-xs font-medium text-[var(--ink-muted)]">{itemWord} {idx + 1}</p>
                {trade ? (
                  intakeAnswerRows(trade.fields, d.details).map((row) => (
                    <p key={row.key} className="text-sm"><span className="font-medium">{row.label}:</span> {row.value}</p>
                  ))
                ) : (
                  <>
                    <p className="mt-1 text-sm"><span className="font-medium">Type:</span> {DEVICE_TYPES.find((type) => type.value === d.deviceType)?.label ?? (d.deviceType || "—")}</p>
                    <p className="text-sm"><span className="font-medium">Model:</span> {shownDeviceName(d.brand, d.model) || "—"}</p>
                    {d.serialOrImei && !trade ? <p className="text-sm"><span className="font-medium">Serial or IMEI:</span> {d.serialOrImei}</p> : null}
                    <p className="text-sm"><span className="font-medium">Service:</span> {SERVICE_LABEL[d.serviceType] ?? d.serviceType}</p>
                  </>
                )}
                <p className="mt-2 text-sm"><span className="font-medium">{trade ? "Instructions" : "Issue"}:</span> {d.issueDescription || "—"}</p>
                {photos[idx]?.length ? <p className="text-sm"><span className="font-medium">Photos:</span> {photos[idx].length}</p> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Mobile: stacked column; Desktop: side by side */}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        {step > 0 ? (
          <button
            type="button"
            disabled={moving || Boolean(busy)}
            onClick={() => setStep((prev) => Math.max(prev - 1, 0))}
            className="btn-premium-secondary w-full rounded-xl py-2 text-sm disabled:opacity-40 sm:w-auto sm:px-4"
          >
            Back
          </button>
        ) : <span />}

        {step < steps.length - 1 ? (
          <button
            type="button"
            disabled={moving}
            onClick={() => void goTo(step + 1)}
            className="btn-premium w-full rounded-xl py-2.5 text-sm font-bold sm:w-auto sm:px-6"
          >
            {moving ? "Checking…" : "Next"}
          </button>
        ) : (
          <div className="w-full sm:w-auto">
            <button
              type="submit"
              disabled={Boolean(busy)}
              className="btn-premium w-full rounded-lg px-3 py-1.5 text-[0.8125rem] disabled:opacity-60 sm:w-auto sm:py-2 sm:text-sm"
            >
              {busy === "photos" ? "Saving photos…" : busy ? "Creating…" : "Create job"}
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
