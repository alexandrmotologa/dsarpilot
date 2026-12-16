import type {
  DsarRequestType,
  RecordCategory,
  RetentionPolicyConfig,
  RetentionVerdict,
} from "@/lib/storage/types";

export interface RetentionInput {
  category: RecordCategory;
  recordDate: string;
  requestType: DsarRequestType;
  hasThirdPartyPii: boolean;
}

export interface RetentionDecision {
  verdict: RetentionVerdict;
  legalBasis: string;
  reason: string;
  retentionUntil: string | null;
  isStatutoryHold: boolean;
}

function addYearsIso(dateStr: string, years: number): string {
  const clean = dateStr.slice(0, 10);
  const parsed = new Date(`${clean}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    const fallback = new Date();
    fallback.setUTCFullYear(fallback.getUTCFullYear() + years);
    return fallback.toISOString().slice(0, 10);
  }
  parsed.setUTCFullYear(parsed.getUTCFullYear() + years);
  return parsed.toISOString().slice(0, 10);
}

export function classifyRecordRetention(
  input: RetentionInput,
  policy: RetentionPolicyConfig,
  evaluationDateIso: string = new Date().toISOString()
): RetentionDecision {
  const evalDate = evaluationDateIso.slice(0, 10);

  if (input.category === "tax_invoice_ledger") {
    const retentionUntil = addYearsIso(input.recordDate, policy.taxRetentionYears);
    if (retentionUntil > evalDate) {
      return {
        verdict: "RETAIN_STATUTORY_TAX",
        legalBasis: "GDPR Art. 17(3)(b)",
        reason: `Protected under ${policy.taxRetentionYears}-year statutory accounting and tax retention through ${retentionUntil}. Disclosed in Art. 15 access packet but excluded from erasure.`,
        retentionUntil,
        isStatutoryHold: true,
      };
    }
    return {
      verdict:
        input.requestType === "ART_15_ACCESS"
          ? "EXPORT_WITH_REDACTION"
          : "ELIGIBLE_FOR_ERASURE",
      legalBasis: "GDPR Art. 17(1)(a)",
      reason: `Statutory ${policy.taxRetentionYears}-year tax retention window expired on ${retentionUntil}. Record is now eligible for disposal.`,
      retentionUntil,
      isStatutoryHold: false,
    };
  }

  if (input.category === "statutory_payroll") {
    const retentionUntil = addYearsIso(
      input.recordDate,
      policy.payrollRetentionYears
    );
    if (retentionUntil > evalDate) {
      return {
        verdict: "RETAIN_STATUTORY_TAX",
        legalBasis: "GDPR Art. 17(3)(b)",
        reason: `Protected under ${policy.payrollRetentionYears}-year statutory payroll and social contribution law through ${retentionUntil}.`,
        retentionUntil,
        isStatutoryHold: true,
      };
    }
    return {
      verdict:
        input.requestType === "ART_15_ACCESS"
          ? "EXPORT_WITH_REDACTION"
          : "ELIGIBLE_FOR_ERASURE",
      legalBasis: "GDPR Art. 17(1)(a)",
      reason: `Statutory ${policy.payrollRetentionYears}-year payroll retention window expired on ${retentionUntil}.`,
      retentionUntil,
      isStatutoryHold: false,
    };
  }

  if (
    input.category === "active_legal_hold" ||
    input.category === "open_chargeback"
  ) {
    return {
      verdict: "RETAIN_LEGAL_DEFENSE",
      legalBasis: "GDPR Art. 17(3)(e)",
      reason:
        input.category === "open_chargeback"
          ? "Open payment dispute / chargeback requires retention for establishment or defense of legal claims."
          : "Active litigation or regulatory hold suspends Art. 17 erasure until hold release.",
      retentionUntil: null,
      isStatutoryHold: true,
    };
  }

  if (
    input.category === "support_chat" &&
    (input.requestType === "ART_15_ACCESS" ||
      input.requestType === "HYBRID_ACCESS_ERASURE" ||
      input.hasThirdPartyPii)
  ) {
    return {
      verdict: "EXPORT_WITH_REDACTION",
      legalBasis: "GDPR Art. 15(4)",
      reason:
        input.requestType === "HYBRID_ACCESS_ERASURE"
          ? "Shared transcript requires third-party PII scrubbing prior to Art. 15 export, then queued for Art. 17 purge."
          : "Shared support transcript contains non-subject PII and must be scrubbed under Art. 15(4) rights-of-others protection.",
      retentionUntil: null,
      isStatutoryHold: false,
    };
  }

  if (input.requestType === "ART_15_ACCESS") {
    return {
      verdict: "EXPORT_WITH_REDACTION",
      legalBasis: "GDPR Art. 15(1)",
      reason:
        "Included in Data Subject Access export with third-party PII checks applied.",
      retentionUntil: null,
      isStatutoryHold: false,
    };
  }

  return {
    verdict: "ELIGIBLE_FOR_ERASURE",
    legalBasis: "GDPR Art. 17(1)",
    reason:
      "No statutory tax exemption or legal hold applies. Queued for system purge upon DPO sign-off.",
    retentionUntil: null,
    isStatutoryHold: false,
  };
}
