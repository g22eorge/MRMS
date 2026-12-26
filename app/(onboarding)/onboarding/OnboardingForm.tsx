"use client";

import { useActionState, useState } from "react";
import { HEARD_FROM } from "@/lib/heard-from";
import { planLabel } from "@/lib/plan-labels";
import { useFormStatus } from "react-dom";
import type { OrgModule } from "@prisma/client";

import {
  MODULE_LABELS,
  MODULE_DESCRIPTIONS,
  TRADE_JOBS_DESCRIPTION,
  MODULE_MIN_PLAN,
  signUpPlanForModules,
} from "@/lib/module-catalog";
import { signUpModulesFor, tradeOffersModule } from "@/lib/trades/modules";
import { tradeLook, type IconShape } from "@/lib/trades/look";
import { TradeIcon } from "@/components/trades/TradeIcon";

// Repair keeps Duukar's gold; its icon on the trade choice is a wrench.
const REPAIR_ICON: readonly IconShape[] = [{ el: "path", d: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6Z" }];
import { ModuleIcon } from "@/components/shared/ModuleIcon";
import { createOrganization, type CreateOrgState } from "./actions";
import { TRIAL_DAYS } from "@/lib/billing-access";

// ── Plan display metadata ─────────────────────────────────────────────────────

// Branded Duukar ladder, harmonised to the accent (gold) — no per-tier rainbow.
// Neither names nor prices live here. Names come from the one label table;
// prices are handed in by the page, which reads the price checkout charges.
// This block used to carry its own copy of both, so the figure a prospect was
// quoted at signup and the figure checkout charged were two independent facts
// that happened to agree.
const PLAN_META = {
  STARTER:    { color: "text-[var(--ink)]",     bg: "bg-[var(--panel-strong)]", border: "border-[var(--line)]" },
  STANDARD:   { color: "text-[var(--accent)]",  bg: "bg-[var(--accent)]/5",     border: "border-[var(--accent)]/25" },
  GROWTH:     { color: "text-[var(--accent)]",  bg: "bg-[var(--accent)]/5",     border: "border-[var(--accent)]/25" },
  PREMIUM:    { color: "text-[var(--accent)]",  bg: "bg-[var(--accent)]/5",     border: "border-[var(--accent)]/25" },
  ENTERPRISE: { color: "text-[var(--accent)]",  bg: "bg-[var(--accent)]/5",     border: "border-[var(--accent)]/25" },
} as const;

const ALL_MODULES = Object.keys(MODULE_LABELS) as OrgModule[];

function fmt(n: number) {
  return `UGX ${n.toLocaleString()}/mo`;
}

// ── Submit button ─────────────────────────────────────────────────────────────

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-premium w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
    >
      {pending ? "Setting up…" : "Start using Duukar"}
    </button>
  );
}

// ── Main form ─────────────────────────────────────────────────────────────────

const initial: CreateOrgState = {};

/** A trade offered at sign up; a new trade made public names the listed trade it starts from. */
type TradeChoice = { key: string; name: string; description: string; base?: string };

export function OnboardingForm({ prices, trades = [] }: { prices: Record<string, number>; trades?: TradeChoice[] }) {
  const [state, action] = useActionState(createOrganization, initial);
  // The business's trade (lib/trades). Asked only when more than one is
  // offered; until then every business is a repair business, as before.
  const askTrade = trades.length > 1;
  const [tradeKey, setTradeKey] = useState("repair");
  // "Something else": the trade in the business's own words, set up by Ask Duukar.
  const [tradeName, setTradeName] = useState("");
  // The listed trade whose modules apply: a public new trade's base.
  const moduleKey = trades.find((t) => t.key === tradeKey)?.base ?? tradeKey;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [businessName, setBusinessName] = useState("");
  const [browserZone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      return "";
    }
  });
  const [selected, setSelected] = useState<Set<OrgModule>>(new Set(["INVOICING", "REPORTS"] as OrgModule[]));

  const recommended = signUpPlanForModules([...selected]);
  const meta = { ...PLAN_META[recommended], label: planLabel(recommended), price: prices[recommended] ?? null };

  // Modules that require a higher plan than STARTER get a badge
  function planBadge(m: OrgModule) {
    const p = MODULE_MIN_PLAN[m];
    if (p === "STARTER") return null;
    return planLabel(p);
  }

  // Picking a trade ticks the modules that trade starts with (lib/trades/modules);
  // the business can still change them on the next step.
  function chooseTrade(key: string) {
    setTradeKey(key);
    setSelected(new Set(signUpModulesFor(trades.find((t) => t.key === key)?.base ?? key)));
  }
  const offeredModules = ALL_MODULES.filter((m) => tradeOffersModule(moduleKey, m));
  const moduleLabel = (m: OrgModule) => (m === "JOBS" && tradeKey !== "repair" ? "Jobs" : MODULE_LABELS[m]);
  const moduleDescription = (m: OrgModule) =>
    m === "JOBS" && tradeKey !== "repair" ? TRADE_JOBS_DESCRIPTION : MODULE_DESCRIPTIONS[m];

  function toggle(m: OrgModule) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(m)) {
        next.delete(m);
      } else {
        next.add(m);
      }
      return next;
    });
  }

  function goToStep2(e: React.FormEvent) {
    e.preventDefault();
    if (businessName.trim().length < 2) return;
    setStep(2);
  }

  function goToStep3(e: React.FormEvent) {
    e.preventDefault();
    if (selected.size === 0) return;
    setStep(3);
  }

  // ── Step indicators ───────────────────────────────────────────────────────

  const steps = [
    { n: 1, label: "Business" },
    { n: 2, label: "Modules" },
    { n: 3, label: "Plan" },
  ];

  return (
    <div className="space-y-6">
      {/* Step indicator */}
      <div className="flex items-center justify-center gap-0">
        {steps.map((s, i) => (
          <div key={s.n} className="flex items-center">
            <div className={`flex h-10 w-10 sm:h-7 sm:w-7 items-center justify-center rounded-full text-xs font-bold transition-colors ${
              step === s.n
                ? "bg-[var(--accent)] text-black"
                : step > s.n
                ? "bg-emerald-500 text-white"
                : "bg-[var(--panel-strong)] text-[var(--ink-muted)]"
            }`}>
              {step > s.n ? "✓" : s.n}
            </div>
            <span className={`ml-1.5 text-xs font-medium ${step === s.n ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
              {s.label}
            </span>
            {i < steps.length - 1 && (
              <div className={`mx-1.5 h-px w-4 sm:mx-3 sm:w-8 ${step > s.n ? "bg-emerald-400" : "bg-[var(--line)]"}`} />
            )}
          </div>
        ))}
      </div>

      {/* ── Step 1: Business name ─────────────────────────────────────────── */}
      {step === 1 && (
        <form onSubmit={goToStep2} className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[var(--ink)]">Your business</h2>
            <p className="text-xs text-[var(--ink-muted)]">Shown on your invoices and messages.</p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="businessName" className="block text-sm font-medium text-[var(--ink)]">
              Business name
            </label>
            <input
              id="businessName"
              name="businessName"
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              required
              minLength={2}
              maxLength={100}
              autoFocus
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
          {askTrade ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-[var(--ink)]">What does your business do?</legend>
              <p className="text-xs text-[var(--ink-muted)]">
                This sets up your screens. It stays with your business.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {trades.map((t) => {
                  const active = tradeKey === t.key;
                  return (
                    <label
                      key={t.key}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-left transition-all ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent)]/5 shadow-sm"
                          : "border-[var(--line)] bg-[var(--panel-strong)] hover:border-[var(--accent)]/40"
                      }`}
                    >
                      <input
                        type="radio"
                        name="tradeChoice"
                        value={t.key}
                        checked={active}
                        onChange={() => chooseTrade(t.key)}
                        className="mt-1 accent-[var(--accent)]"
                      />
                      {(() => {
                        // Each trade in its own colour and icon, as its workspace will look.
                        const look = tradeLook(t.base ?? t.key);
                        return (
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
                            style={{ backgroundColor: `${look?.accent ?? "#C9A227"}26`, color: look?.accent ?? "#C9A227" }}
                          >
                            <TradeIcon shapes={look?.icon ?? REPAIR_ICON} size={20} />
                          </span>
                        );
                      })()}
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-[var(--ink)]">{t.name}</span>
                        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-[var(--ink-muted)]">{t.description}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {tradeKey === "custom" ? (
                <div className="space-y-1 pt-1">
                  <label htmlFor="tradeName" className="block text-sm font-medium text-[var(--ink)]">What is your trade?</label>
                  <input
                    id="tradeName"
                    value={tradeName}
                    onChange={(e) => setTradeName(e.target.value)}
                    maxLength={40}
                    placeholder="Bakery, car wash, photography…"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                  <p className="text-xs text-[var(--ink-muted)]">
                    Ask Duukar sets up your job stages, questions and client messages in your trade&apos;s words. You can change them later in Settings.
                  </p>
                </div>
              ) : null}
            </fieldset>
          ) : null}
          <button
            type="submit"
            disabled={businessName.trim().length < 2}
            className="btn-premium w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
          >
            Next: Choose modules →
          </button>
        </form>
      )}

      {/* ── Step 2: Module selection ──────────────────────────────────────── */}
      {step === 2 && (
        <form onSubmit={goToStep3} className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[var(--ink)]">What does your business need?</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Pick what you&apos;ll use. You can change this later.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {offeredModules.map((m) => {
              const active = selected.has(m);
              const badge = planBadge(m);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggle(m)}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-all ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)]/5 shadow-sm"
                      : "border-[var(--line)] bg-[var(--panel-strong)] hover:border-[var(--accent)]/40"
                  }`}
                >
                  <ModuleIcon module={m} className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className="text-sm font-semibold text-[var(--ink)]">{moduleLabel(m)}</span>
                      {badge && (
                        <span className="whitespace-nowrap rounded-full bg-[var(--panel-strong)] px-1.5 py-0.5 text-[0.75rem] font-bold text-[var(--ink-muted)] border border-[var(--line)]">
                          {badge}+
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[0.8125rem] leading-snug text-[var(--ink-muted)]">
                      {moduleDescription(m)}
                    </p>
                  </div>
                  <div className={`mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 transition-colors ${
                    active ? "border-[var(--accent)] bg-[var(--accent)]" : "border-[var(--line)]"
                  }`} />
                </button>
              );
            })}
          </div>

          {selected.size === 0 && (
            <p className="text-center text-xs text-amber-600">Select at least one module to continue.</p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="rounded-lg border border-[var(--line)] px-4 py-2.5 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              ← Back
            </button>
            <button
              type="submit"
              disabled={selected.size === 0}
              className="btn-premium flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              Next: Review plan →
            </button>
          </div>
        </form>
      )}

      {/* ── Step 3: Plan preview + final submit ───────────────────────────── */}
      {step === 3 && (
        <form action={action} className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          {/* Hidden fields passed to server action */}
          <input type="hidden" name="businessName" value={businessName} />
          {askTrade ? <input type="hidden" name="tradeKey" value={tradeKey} /> : null}
          {askTrade && tradeKey === "custom" ? <input type="hidden" name="tradeName" value={tradeName} /> : null}
          {/* The browser's own time zone, so the business starts on its own clock. */}
          <input type="hidden" name="timezone" value={browserZone} suppressHydrationWarning />
          {[...selected].map((m) => (
            <input key={m} type="hidden" name="module" value={m} />
          ))}

          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              {meta.price == null ? "Your plan" : `You start with ${TRIAL_DAYS} days of ${meta.label}`}
            </h2>
          </div>

          {/* Plan card */}
          <div className={`rounded-xl border p-4 ${meta.bg} ${meta.border}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className={`text-lg font-bold ${meta.color}`}>{meta.label}</p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {meta.price == null
                    ? "Free, no card needed"
                    : `Then ${fmt(meta.price)}, or stay on the free plan. No payment now.`}
                </p>
              </div>
            </div>
          </div>

          {/* Selected modules summary */}
          <div className="rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3">
            <p className="mb-2 text-[0.75rem] font-bold text-[var(--ink-muted)]">
              Your modules
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[...selected].map((m) => (
                <span key={m} className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--panel)] px-2 py-0.5 text-xs font-medium text-[var(--ink)]">
                  <ModuleIcon module={m} className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>{moduleLabel(m)}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="heardFrom" className="block text-sm font-medium text-[var(--ink)]">
              How did you hear about Duukar? <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
            </label>
            <select
              id="heardFrom"
              name="heardFrom"
              defaultValue=""
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              <option value="">Choose one</option>
              {HEARD_FROM.map((h) => (
                <option key={h.value} value={h.value}>{h.label}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="phone" className="block text-sm font-medium text-[var(--ink)]">
              Your WhatsApp number <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              maxLength={30}
              aria-describedby="phone-use"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <p id="phone-use" className="text-xs text-[var(--ink-muted)]">We use it for messages about your account and payments. Reply STOP to end them.</p>
          </div>

          {state.error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
              {state.error}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="rounded-lg border border-[var(--line)] px-4 py-2.5 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              ← Back
            </button>
            <div className="flex-1">
              <SubmitButton />
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
