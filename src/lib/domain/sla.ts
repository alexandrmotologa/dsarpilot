import type {
  DsarRequest,
  RetentionPolicyConfig,
  SlaHealth,
} from "@/lib/storage/types";

const MS_PER_DAY = 86_400_000;

function toUtcMidnightMs(isoOrDate: string): number {
  const datePart = isoOrDate.slice(0, 10);
  const parsed = Date.parse(`${datePart}T00:00:00.000Z`);
  if (Number.isNaN(parsed)) {
    const now = new Date();
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  }
  return parsed;
}

export function addUtcDays(isoOrDate: string, days: number): string {
  const baseMs = toUtcMidnightMs(isoOrDate);
  const target = new Date(baseMs + days * MS_PER_DAY);
  return target.toISOString().slice(0, 10);
}

export function calculateDueDate(
  intakeDate: string,
  baseSlaDays = 30,
  extendedDays = 0
): string {
  return addUtcDays(intakeDate, baseSlaDays + extendedDays);
}

export interface SlaEvaluation {
  daysRemaining: number;
  elapsedDays: number;
  totalWindowDays: number;
  health: SlaHealth;
  label: string;
  canExtend: boolean;
}

export function evaluateSla(
  request: Pick<DsarRequest, "intakeDate" | "dueDate" | "extendedDays" | "status">,
  policy: Pick<
    RetentionPolicyConfig,
    "dueSoonThresholdDays" | "criticalThresholdDays"
  >,
  nowIso: string = new Date().toISOString()
): SlaEvaluation {
  const intakeMs = toUtcMidnightMs(request.intakeDate);
  const dueMs = toUtcMidnightMs(request.dueDate);
  const nowMs = toUtcMidnightMs(nowIso);

  const totalWindowDays = Math.max(1, Math.round((dueMs - intakeMs) / MS_PER_DAY));
  const elapsedDays = Math.max(0, Math.round((nowMs - intakeMs) / MS_PER_DAY));
  const daysRemaining = Math.round((dueMs - nowMs) / MS_PER_DAY);

  if (request.status === "COMPLETED") {
    return {
      daysRemaining,
      elapsedDays,
      totalWindowDays,
      health: "COMPLETED",
      label: "Fulfilled",
      canExtend: false,
    };
  }

  let health: SlaHealth = "ON_TRACK";
  let label = `${daysRemaining}d remaining`;

  if (daysRemaining < 0) {
    health = "OVERDUE";
    label = `${Math.abs(daysRemaining)}d overdue`;
  } else if (daysRemaining === 0) {
    health = "CRITICAL";
    label = "Due today";
  } else if (daysRemaining <= policy.criticalThresholdDays) {
    health = "CRITICAL";
    label = `${daysRemaining}d left (Critical)`;
  } else if (daysRemaining <= policy.dueSoonThresholdDays) {
    health = "DUE_SOON";
    label = `${daysRemaining}d left (Due soon)`;
  }

  return {
    daysRemaining,
    elapsedDays,
    totalWindowDays,
    health,
    label,
    canExtend: request.extendedDays === 0,
  };
}

export function validateArt12Extension(
  extendedDays: number,
  justification: string
): { valid: boolean; error?: string } {
  if (extendedDays !== 60) {
    return {
      valid: false,
      error: "GDPR Art. 12(3) extension must be 60 calendar days.",
    };
  }
  const trimmed = justification.trim();
  if (trimmed.length < 20) {
    return {
      valid: false,
      error:
        "Provide a DPO complexity justification of at least 20 characters before extending the 30-day statutory deadline.",
    };
  }
  return { valid: true };
}
