/**
 * The dashboard's Today cards for a business with a trade (trade workspaces):
 * each card counts the business's own jobs by stage, by a date asked at
 * intake, by an answer, by a deposit not yet taken, or by a service falling
 * due after earlier work.
 *
 * The counting is pure (todayCardCounts) and tested; loadTodayCards reads the
 * jobs. Server only for the loader.
 */
import { FINISHED_JOB_STATUSES, type JobStatus } from "@/lib/job-status";
import { prisma } from "@/lib/prisma";
import { currentStage } from "./stage-moves";
import type { TradeStage } from "./templates";
import type { TodayCard, TradeWorkspace } from "./workspace";

export type TodayJob = {
  id: string;
  jobNumber: string;
  status: JobStatus;
  stageKey: string | null;
  intakeDetails: unknown;
  /** Paid in, as deposit or any payment, on the job's invoice. */
  paid: boolean;
  /** A booked appointment (a tailor's fitting). */
  appointmentAt?: Date | null;
};

export type DoneJob = { id: string; jobNumber: string; clientId: string; serial: string | null; completedAt: Date; laterJob: boolean };

export type TodayCardResult = {
  title: string;
  count: number;
  /** Up to three job numbers to name on the card. */
  jobs: { id: string; jobNumber: string }[];
  /** For a shop's cards: up to three things to open, in place of jobs. */
  links?: { href: string; label: string }[];
};

const DAY = 86_400_000;

function answer(details: unknown, field: string): string {
  if (!details || typeof details !== "object") return "";
  const v = (details as Record<string, unknown>)[field];
  return typeof v === "string" ? v.trim() : "";
}

/** A YYYY-MM-DD answer as the start of that day, UTC. */
function dateAnswer(details: unknown, field: string): number | null {
  const v = answer(details, field);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) ? t : null;
}

export function todayCardCounts(input: {
  cards: readonly TodayCard[];
  stages: readonly TradeStage[];
  open: readonly TodayJob[];
  done: readonly DoneJob[];
  serviceMonths: number | null;
  now: Date;
}): TodayCardResult[] {
  const { stages, now } = input;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const stageOf = (j: TodayJob) => currentStage(stages, j);
  const indexOf = (key: string) => stages.findIndex((s) => s.key === key);

  return input.cards.map((card) => {
    let hits: { id: string; jobNumber: string }[] = [];
    switch (card.kind) {
      case "stages":
        hits = input.open.filter((j) => card.stages.includes(stageOf(j)?.key ?? ""));
        break;
      case "dateWithin": {
        const until = today + card.days * DAY;
        // Overdue dates count too: they are the most urgent of all.
        hits = input.open.filter((j) => {
          const d = dateAnswer(j.intakeDetails, card.field);
          return d !== null && d <= until;
        });
        break;
      }
      case "answerYes": {
        const before = indexOf(card.beforeStage);
        hits = input.open.filter((j) => {
          if (answer(j.intakeDetails, card.field) !== "Yes") return false;
          const here = stageOf(j);
          return here ? stages.indexOf(here) < before : true;
        });
        break;
      }
      case "noDeposit":
        // Only jobs just booked in: a deposit is asked at the first stage.
        hits = input.open.filter((j) => !j.paid && (stageOf(j)?.key ?? stages[0]?.key) === stages[0]?.key);
        break;
      case "appointments": {
        const from = now.getTime();
        const until = from + card.days * DAY;
        hits = input.open
          .filter((j) => j.appointmentAt && j.appointmentAt.getTime() >= from - DAY && j.appointmentAt.getTime() <= until)
          .sort((a, b) => a.appointmentAt!.getTime() - b.appointmentAt!.getTime());
        break;
      }
      case "serviceDue": {
        if (!input.serviceMonths) break;
        const months = input.serviceMonths;
        const until = today + card.days * DAY;
        hits = input.done.filter((j) => {
          if (j.laterJob) return false;
          const due = new Date(j.completedAt);
          due.setUTCMonth(due.getUTCMonth() + months);
          return due.getTime() <= until;
        });
        break;
      }
      // A shop's cards are counted by lib/trades/shop-today.
      default:
        break;
    }
    return { title: card.title, count: hits.length, jobs: hits.slice(0, 3).map((h) => ({ id: h.id, jobNumber: h.jobNumber })) };
  });
}

/** The Today cards for a business, or an empty list for repair. */
export async function loadTodayCards(
  orgId: string,
  workspace: TradeWorkspace | null,
  stages: readonly TradeStage[] | null,
  branchWhere: Record<string, unknown> = {},
): Promise<TodayCardResult[]> {
  if (!workspace || !stages || workspace.today.length === 0) return [];
  const finished = [...FINISHED_JOB_STATUSES] as JobStatus[];
  const openRows = await prisma.job
    .findMany({
      where: { orgId, ...branchWhere, status: { notIn: finished } },
      orderBy: { receivedAt: "asc" },
      take: 1000,
      select: {
        id: true, jobNumber: true, status: true, stageKey: true, intakeDetails: true, appointmentAt: true,
        invoice: { select: { payments: { select: { id: true }, take: 1 } } },
      },
    })
    .catch(() => []);
  const open: TodayJob[] = openRows.map((j) => ({
    id: j.id, jobNumber: j.jobNumber, status: j.status as JobStatus, stageKey: j.stageKey, intakeDetails: j.intakeDetails,
    paid: (j.invoice?.payments.length ?? 0) > 0, appointmentAt: j.appointmentAt,
  }));

  let done: DoneJob[] = [];
  if (workspace.serviceMonths && workspace.today.some((c) => c.kind === "serviceDue")) {
    const now = Date.now();
    const from = new Date(now - (workspace.serviceMonths * 31 + 60) * DAY);
    const rows = await prisma.job
      .findMany({
        where: { orgId, ...branchWhere, status: { in: ["COMPLETED", "DELIVERED"] }, completedAt: { gte: from } },
        orderBy: { completedAt: "desc" },
        take: 1000,
        select: { id: true, jobNumber: true, clientId: true, serialOrImei: true, model: true, completedAt: true, receivedAt: true },
      })
      .catch(() => []);
    // A later job for the same client and the same machine or vehicle means the
    // service was already booked.
    const latest = new Map<string, number>();
    const allForClients = await prisma.job
      .findMany({
        where: { orgId, clientId: { in: [...new Set(rows.map((r) => r.clientId).filter(Boolean) as string[])] } },
        select: { clientId: true, serialOrImei: true, model: true, receivedAt: true },
      })
      .catch(() => []);
    for (const j of allForClients) {
      const key = `${j.clientId}|${(j.serialOrImei || j.model || "").toLowerCase()}`;
      latest.set(key, Math.max(latest.get(key) ?? 0, j.receivedAt.getTime()));
    }
    done = rows
      .filter((r) => r.completedAt && r.clientId)
      .map((r) => {
        const key = `${r.clientId}|${(r.serialOrImei || r.model || "").toLowerCase()}`;
        return {
          id: r.id, jobNumber: r.jobNumber, clientId: r.clientId as string, serial: r.serialOrImei,
          completedAt: r.completedAt as Date, laterJob: (latest.get(key) ?? 0) > r.receivedAt.getTime(),
        };
      });
  }

  return todayCardCounts({ cards: workspace.today, stages, open, done, serviceMonths: workspace.serviceMonths, now: new Date() });
}
