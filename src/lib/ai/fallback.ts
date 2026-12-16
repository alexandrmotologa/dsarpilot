import type {
  DsarRequest,
  RetentionPolicyConfig,
} from "@/lib/storage/types";

export interface DraftLetterInput {
  request: Pick<
    DsarRequest,
    | "referenceCode"
    | "requestType"
    | "subjectName"
    | "subjectEmail"
    | "intakeDate"
    | "dueDate"
    | "extendedDays"
    | "extensionJustification"
    | "identityVerified"
    | "records"
    | "redactionSummary"
    | "dpoReviewer"
  >;
  policy: Pick<
    RetentionPolicyConfig,
    "controllerName" | "controllerEmail" | "dpoDefaultReviewer" | "taxRetentionYears"
  >;
  tone?: "formal_eu" | "concise_plain";
}

export function buildDeterministicGdprLetter(input: DraftLetterInput): string {
  const { request, policy } = input;
  const reviewer = request.dpoReviewer || policy.dpoDefaultReviewer;
  const today =
    (request as { updatedAt?: string }).updatedAt?.slice(0, 10) ||
    request.intakeDate;

  const taxRecords = request.records.filter(
    (r) => r.retentionVerdict === "RETAIN_STATUTORY_TAX"
  );
  const legalRecords = request.records.filter(
    (r) => r.retentionVerdict === "RETAIN_LEGAL_DEFENSE"
  );
  const erasableRecords = request.records.filter(
    (r) => r.retentionVerdict === "ELIGIBLE_FOR_ERASURE"
  );
  const redactedRecords = request.records.filter(
    (r) => r.retentionVerdict === "EXPORT_WITH_REDACTION"
  );

  const scopeLine =
    request.requestType === "ART_15_ACCESS"
      ? "your Data Subject Access Request under Article 15 of the General Data Protection Regulation (GDPR)"
      : request.requestType === "ART_17_ERASURE"
        ? "your Request for Erasure under Article 17 of the General Data Protection Regulation (GDPR)"
        : "your combined Access (Article 15) and Erasure (Article 17) Request under the General Data Protection Regulation (GDPR)";

  const sections: string[] = [];

  sections.push(
    `${policy.controllerName}\nOffice of the Data Protection Officer\n${policy.controllerEmail}\nDate: ${today}\nReference: ${request.referenceCode}`
  );

  sections.push(`Dear ${request.subjectName},`);

  sections.push(
    `We write in response to ${scopeLine}, logged on ${request.intakeDate} for ${request.subjectEmail}. In accordance with Article 12(3) GDPR, our statutory response deadline is ${request.dueDate}.`
  );

  if (request.extendedDays > 0 && request.extensionJustification) {
    sections.push(
      `Notice of Article 12(3) Extension: Due to the complexity and volume of records involved, the response window has been extended by ${request.extendedDays} calendar days (${request.extensionJustification}).`
    );
  }

  sections.push(
    `1. Discovery Summary\nAcross our connected systems (CRM, Billing, Support, and Product Telemetry), we identified ${request.redactionSummary.totalRecords} matching record(s) linked to your verified account identifiers.`
  );

  if (request.requestType !== "ART_17_ERASURE") {
    sections.push(
      `2. Article 15 Access Package and Third-Party Protection (Article 15(4))\nYour structured Article 15 export package includes ${redactedRecords.length + taxRecords.length + legalRecords.length} disclosed record(s). To protect the rights and freedoms of other individuals under Article 15(4) GDPR, ${request.redactionSummary.thirdPartyTokensScrubbed} third-party personal data token(s) (non-subject staff emails, external contacts, or third-party bank identifiers) were scrubbed before assembly while keeping your own identifiers intact.`
    );
  }

  if (request.requestType !== "ART_15_ACCESS") {
    const erasureSectionNum = request.requestType === "ART_17_ERASURE" ? "2" : "3";
    sections.push(
      `${erasureSectionNum}. Article 17 Erasure Execution\nWe have queued ${erasableRecords.length} non-exempt record(s) (marketing profiles, analytics telemetry, and non-statutory CRM attributes) for permanent deletion upon DPO sign-off.`
    );
  }

  if (taxRecords.length > 0 || legalRecords.length > 0) {
    const exemptionLines: string[] = [];
    if (taxRecords.length > 0) {
      const dates = taxRecords
        .map((r) => `${r.summary} (retained until ${r.retentionUntil ?? "statutory expiry"})`)
        .join("; ");
      exemptionLines.push(
        `- Statutory Tax and Accounting Retention (Article 17(3)(b) GDPR): ${taxRecords.length} financial/invoice record(s) cannot be erased during the mandatory ${policy.taxRetentionYears}-year fiscal retention window: ${dates}. These records remain locked from marketing or operational use and will be purged once the statutory period expires.`
      );
    }
    if (legalRecords.length > 0) {
      exemptionLines.push(
        `- Establishment or Defense of Legal Claims (Article 17(3)(e) GDPR): ${legalRecords.length} record(s) subject to an active legal hold or open payment dispute are temporarily retained until resolution.`
      );
    }
    sections.push(
      `Statutory Exemptions Applied\n${exemptionLines.join("\n")}`
    );
  }

  sections.push(
    `Rights and Supervisory Authority\nUnder Article 12(4) and Article 77 GDPR, you have the right to lodge a complaint with your national supervisory authority or seek a judicial remedy if you believe this request has not been handled in accordance with EU data protection law. For follow-up inquiries citing ${request.referenceCode}, contact ${policy.controllerEmail}.`
  );

  sections.push(`Sincerely,\n${reviewer}\nData Protection Officer\n${policy.controllerName}`);

  return sections.join("\n\n");
}
