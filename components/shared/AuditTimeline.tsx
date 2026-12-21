import { formatMoney } from "@/lib/currency";
import { formatEATDateTime } from "@/lib/date-eat";
import { JOB_STATUSES, type JobStatus } from "@/lib/job-status";
import { staffStatusLabel } from "@/lib/trades/status-words";
import type { TradeStage } from "@/lib/trades/templates";

type AuditItem = {
  id: string;
  jobId?: string | null;
  action: string;
  detail: string | null;
  // Text when the job page has passed the job through JSON, as it does.
  createdAt: Date | string;
  user: { name: string };
};

type ActionMeta = {
  icon: string;
  chipClass: string;
  panelClass: string;
};

function getActionMeta(action: string): ActionMeta {
  if (action.includes("CREATED")) {
    return {
      icon: "+",
      chipClass: "bg-[var(--accent)] text-white border-[var(--accent)]",
      panelClass: "border-[var(--accent)]",
    };
  }
  if (action.includes("STATUS") || action.includes("UPDATE")) {
    return {
      icon: "~",
      chipClass: "bg-[var(--panel-strong)] text-[var(--ink)] border-[var(--line)]",
      panelClass: "border-[var(--line)]",
    };
  }
  if (action.includes("PAY") || action.includes("BILL") || action.includes("INVOICE") || action.includes("COST")) {
    return {
      icon: "$",
      chipClass: "bg-[#0b0b0b] text-white/90 border-white/10",
      panelClass: "border-[var(--line)]",
    };
  }
  if (action.includes("CLOSED") || action.includes("DECLINED")) {
    return {
      icon: "x",
      chipClass: "bg-[var(--panel)] text-[var(--ink-muted)] border-[var(--line)]",
      panelClass: "border-[var(--line)]",
    };
  }
  return {
    icon: "i",
    chipClass: "bg-[var(--panel)] text-[var(--ink)] border-[var(--line)]",
    panelClass: "border-[var(--line)]",
  };
}

function formatActionLabel(action: string) {
  const words = action.toLowerCase().replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Bookkeeping the entry carries, not something a person reads: which job it
// is (the page says so), and whether test data made it.
const HIDDEN_DETAIL_KEYS = new Set(["jobId", "jobNumber", "seeded", "training"]);

function parseDetail(detail: string | null): Record<string, unknown> | null {
  if (!detail) return null;
  try {
    const parsed = JSON.parse(detail) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function formatDetailKey(key: string) {
  if (key === "jobNumber") return "Job #";
  if (key === "seeded") return "Seeded";
  if (key === "training") return "Training";
  if (key === "note") return "Note";
  if (key === "serialOrImei") return "Serial number or IMEI";
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What the entries are read against: the business's stages and currency. */
type DetailContext = {
  stages: readonly TradeStage[] | null;
  currency?: string;
};

const STATUS_KEYS = new Set(["status", "requestedStatus", "fromStatus", "toStatus", "nextStatus", "previousStatus"]);
const STAGE_KEYS = new Set(["stageKey", "fromStage", "toStage"]);
const MONEY_KEY = /amount|bill|cost|total|price|paid|balance|charge|deposit/i;
const CODE_VALUE = /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;

function isJobStatus(value: unknown): value is JobStatus {
  return typeof value === "string" && (JOB_STATUSES as readonly string[]).includes(value);
}

/**
 * Whether a key is shown. A business with stages reads a move by its stages,
 * so the status underneath (In repair, for a printer's Printing) is left out.
 */
function showsDetailKey(key: string, entry: Record<string, unknown>, ctx: DetailContext) {
  if (HIDDEN_DETAIL_KEYS.has(key)) return false;
  const staged = Boolean(ctx.stages && ctx.stages.length > 0);
  if (staged && STATUS_KEYS.has(key)) return !("fromStage" in entry || "toStage" in entry);
  return true;
}

function formatDetailValue(key: string, value: unknown, ctx: DetailContext) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return MONEY_KEY.test(key) ? formatMoney(value, ctx.currency) : String(value);
  if (typeof value === "string") {
    if (STAGE_KEYS.has(key)) return ctx.stages?.find((stage) => stage.key === value)?.label ?? value;
    if (STATUS_KEYS.has(key) && isJobStatus(value)) {
      return staffStatusLabel(value, ctx.stages && ctx.stages.length > 0 ? "staged" : undefined);
    }
    if (CODE_VALUE.test(value)) {
      const words = value.toLowerCase().replaceAll("_", " ");
      return words.charAt(0).toUpperCase() + words.slice(1);
    }
    return value;
  }
  return JSON.stringify(value);
}

function getTrainingSummary(action: string, detailObject: Record<string, unknown> | null) {
  if (!detailObject) return null;
  const isSeeded = detailObject.seeded === true;
  const isTraining = detailObject.training === true;
  if (!isSeeded && !isTraining) return null;

  const jobNumber = typeof detailObject.jobNumber === "string" ? detailObject.jobNumber : null;
  if (action === "JOB_CREATED" && jobNumber) {
    return `Training seed created ${jobNumber}.`;
  }
  if (typeof detailObject.note === "string" && detailObject.note.trim().length > 0) {
    return detailObject.note;
  }
  return "Training dataset activity recorded.";
}

export function AuditTimeline({
  items,
  stages = null,
  currency,
}: {
  items: AuditItem[];
  /** The business's trade stages; null for repair. */
  stages?: readonly TradeStage[] | null;
  currency?: string;
}) {
  const ctx: DetailContext = { stages, currency };
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const detailObject = parseDetail(item.detail);
        const trainingSummary = getTrainingSummary(item.action, detailObject);
        const detailEntries = detailObject ? Object.entries(detailObject).filter(([key, value]) => showsDetailKey(key, detailObject, ctx) && value !== "" && value != null) : [];
        const actionMeta = getActionMeta(item.action);

        const cardCls = `rounded-lg border bg-[var(--panel-strong)] p-3 ${actionMeta.panelClass}`;
        const inner = (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1 text-[0.8125rem] font-bold ${actionMeta.chipClass}`}>
                  {actionMeta.icon}
                </span>
                {formatActionLabel(item.action)}
              </p>
              <p className="text-xs text-[var(--ink-muted)]">{formatEATDateTime(item.createdAt)}</p>
            </div>
            <p className="text-xs text-[var(--ink-muted)]">by {item.user.name}</p>
            {trainingSummary ? (
              <p className="mt-2 rounded-md border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2 py-1 text-xs text-[var(--accent)]">{trainingSummary}</p>
            ) : null}
            {detailEntries.length > 0 ? (
              <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                {detailEntries.map(([key, value]) => (
                  <div key={key} className="rounded-md border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5">
                    <dt className="text-[0.8125rem] text-[var(--ink-muted)]">{formatDetailKey(key)}</dt>
                    <dd className="mt-0.5 break-words text-xs font-medium text-[var(--ink)]">{formatDetailValue(key, value, ctx)}</dd>
                  </div>
                ))}
              </dl>
            ) : item.detail && !detailObject ? (
              <pre className="mt-2 overflow-x-auto text-xs text-[var(--ink)]">{item.detail}</pre>
            ) : null}
          </>
        );

        // Shown on the job's own page: a link to the job went nowhere.
        return item.jobId ? (
          <div key={item.id} className={cardCls}>
            {inner}
          </div>
        ) : (
          <div key={item.id} className={cardCls}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <span className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1 text-[0.8125rem] font-bold ${actionMeta.chipClass}`}>
                  {actionMeta.icon}
                </span>
                {formatActionLabel(item.action)}
              </p>
              <p className="text-xs text-[var(--ink-muted)]">{formatEATDateTime(item.createdAt)}</p>
            </div>
            <p className="text-xs text-[var(--ink-muted)]">by {item.user.name}</p>
            {trainingSummary ? (
              <p className="mt-2 rounded-md border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2 py-1 text-xs text-[var(--accent)]">{trainingSummary}</p>
            ) : null}
            {inner}
          </div>
        );
      })}
    </div>
  );
}
