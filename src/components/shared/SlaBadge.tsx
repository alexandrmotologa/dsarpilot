"use client";

import type { SlaHealth } from "@/lib/storage/types";

interface SlaBadgeProps {
  health: SlaHealth;
  label: string;
}

const HEALTH_STYLES: Record<SlaHealth, string> = {
  ON_TRACK: "border-[#CBD5E1] bg-[#F8FAFC] text-[#1E293B]",
  DUE_SOON: "border-[#FCD34D] bg-[#FEF3C7] text-[#92400E]",
  CRITICAL: "border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]",
  OVERDUE: "border-[#991B1B] bg-[#991B1B] text-white",
  COMPLETED: "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]",
};

export function SlaBadge({ health, label }: SlaBadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-xs font-medium tabular-nums whitespace-nowrap shrink-0 ${HEALTH_STYLES[health]}`}
    >
      {label}
    </span>
  );
}
