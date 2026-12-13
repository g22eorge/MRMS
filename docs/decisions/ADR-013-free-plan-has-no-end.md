# ADR-013: The basic plan is free with no end date

Date: 2026-12-13
Status: accepted (owner's decision) and built

## Context

The website offers a free plan (`STARTER`, shown as "Duukar"). Every new
business was given a 30-day trial date whatever its plan, so one on the free
plan became read-only after a month, and Billing offered no way to stay on it.

## Decision

- **Free means free.** `getOrgAccess` never makes `STARTER` read-only for a
  date or a billing status. Only switching the organisation off does. Its plan
  limits (2 team members, 20 jobs a month and so on) still apply.
- **Sign-up.** A business whose modules fit the free plan starts with no trial
  date. One that picks a paid module gets a 30-day trial of that plan, as before.
- **Moving to it.** When a trial or paid time is over, or during a trial, an
  administrator can move to the free plan in Settings, Billing
  (`lib/billing/free-plan.ts`). It is a choice, never automatic, and it is
  refused while paid time is left. Modules the free plan does not cover switch
  off in the same transaction; no record is deleted.
- **One trial.** The 14-day trial is for a free business with no trial date.
  The date is kept when a business moves to the free plan, so nobody can take
  one trial after another.

- **One way on.** The platform console setting the plan to free goes through the
  same function, so paid modules never stay on. Module switches lock the
  business's row and re-read its plan.

## Consequences

- The free plan is stored as `STARTER` with status `TRIALING`. Show it with
  `platformStatus`, and never count it as a trial.
- People already in the business stay when it moves to the free plan, even
  above the limit of 2; no one can be added until it is under the limit. Branches and an uploaded
  logo stay too.
