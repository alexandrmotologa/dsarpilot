export type DsarRequestType =
  | "ART_15_ACCESS"
  | "ART_17_ERASURE"
  | "HYBRID_ACCESS_ERASURE";

export type DsarStatus =
  | "INTAKE"
  | "IDENTITY_PENDING"
  | "DISCOVERY_COMPLETE"
  | "DPO_REVIEW"
  | "COMPLETED";

export type SlaHealth =
  | "ON_TRACK"
  | "DUE_SOON"
  | "CRITICAL"
  | "OVERDUE"
  | "COMPLETED";

export type SystemType = "CRM" | "SUPPORT" | "BILLING" | "TELEMETRY";

export type SystemSourceFormat = "csv" | "json" | "txt";

export type RecordCategory =
  | "crm_profile"
  | "marketing_profile"
  | "analytics_events"
  | "support_chat"
  | "tax_invoice_ledger"
  | "statutory_payroll"
  | "active_legal_hold"
  | "open_chargeback";

export type RetentionVerdict =
  | "ELIGIBLE_FOR_ERASURE"
  | "RETAIN_STATUTORY_TAX"
  | "RETAIN_LEGAL_DEFENSE"
  | "EXPORT_WITH_REDACTION";

export type VerificationMethod =
  | "pending"
  | "signed_portal_session"
  | "government_id_check"
  | "dkim_verified_email";

export interface SystemDumpSource {
  id: string;
  name: string;
  systemType: SystemType;
  format: SystemSourceFormat;
  rawContent: string;
  charCount: number;
  uploadedAt: string;
}

export interface RedactionSpan {
  start: number;
  end: number;
  piiType: "email" | "phone" | "iban" | "tax_id" | "person_name";
  originalPreview: string;
  replacementToken: string;
}

export interface DiscoveredRecord {
  id: string;
  sourceId: string;
  sourceName: string;
  systemType: SystemType;
  category: RecordCategory;
  recordDate: string;
  summary: string;
  matchedIdentifiers: string[];
  retentionVerdict: RetentionVerdict;
  retentionReason: string;
  legalBasis: string;
  retentionUntil: string | null;
  originalText: string;
  scrubbedText: string;
  redactionSpans: RedactionSpan[];
  thirdPartyTokensCount: number;
  purged: boolean;
}

export interface RedactionSummary {
  totalRecords: number;
  erasableCount: number;
  taxRetentionCount: number;
  legalHoldCount: number;
  exportWithRedactionCount: number;
  thirdPartyTokensScrubbed: number;
  verifiedZeroLeaks: boolean;
  leakedIndicators: string[];
  subjectIdentifiersPreserved: number;
}

export interface DsarRequest {
  id: string;
  referenceCode: string;
  requestType: DsarRequestType;
  subjectName: string;
  subjectEmail: string;
  subjectPhone: string;
  subjectIban: string;
  customerId: string;
  identityVerified: boolean;
  verificationMethod: VerificationMethod;
  intakeDate: string;
  dueDate: string;
  extendedDays: number;
  extensionJustification: string;
  status: DsarStatus;
  dpoSignoff: boolean;
  dpoReviewer: string;
  dpoNotes: string;
  sources: SystemDumpSource[];
  records: DiscoveredRecord[];
  redactionSummary: RedactionSummary;
  responseLetter: string;
  aiEngine: string;
  createdAt: string;
  updatedAt: string;
}

export interface RetentionPolicyConfig {
  taxRetentionYears: 5 | 7;
  payrollRetentionYears: 5 | 7;
  defaultSlaDays: number;
  dueSoonThresholdDays: number;
  criticalThresholdDays: number;
  redactionPrefix: string;
  scrubThirdPartyNames: boolean;
  scrubThirdPartyIbans: boolean;
  dpoDefaultReviewer: string;
  controllerName: string;
  controllerEmail: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  requestId: string;
  actor: "SYSTEM" | "DPO" | "ANALYST";
  actorName: string;
  action: string;
  summary: string;
  minutesSaved: number;
}

export interface OutboxMessage {
  id: string;
  timestamp: string;
  channel: "SLACK_DPO" | "SUBJECT_EMAIL" | "WEBHOOK";
  recipient: string;
  subject: string;
  bodyPreview: string;
  payloadJson: Record<string, unknown>;
  deliveryStatus: "QUEUED" | "DISPATCHED" | "FAILED";
  requestId: string;
}

export interface DsarWorkspaceState {
  workspaceId: string;
  version: number;
  policy: RetentionPolicyConfig;
  requests: DsarRequest[];
  auditLog: AuditLogEntry[];
  outbox: OutboxMessage[];
  updatedAt: string;
}

export const REQUEST_TYPE_LABELS: Record<DsarRequestType, string> = {
  ART_15_ACCESS: "GDPR Art. 15 Access",
  ART_17_ERASURE: "GDPR Art. 17 Erasure",
  HYBRID_ACCESS_ERASURE: "Art. 15 Access + Art. 17 Erasure",
};

export const STATUS_LABELS: Record<DsarStatus, string> = {
  INTAKE: "Intake Logged",
  IDENTITY_PENDING: "Identity Verification Gate",
  DISCOVERY_COMPLETE: "Discovery & Redaction Ready",
  DPO_REVIEW: "DPO Sign-Off Required",
  COMPLETED: "Fulfilled & Sealed",
};

export const VERDICT_LABELS: Record<RetentionVerdict, string> = {
  ELIGIBLE_FOR_ERASURE: "Eligible for Erasure",
  RETAIN_STATUTORY_TAX: "Retained (Tax Law Art. 17(3)(b))",
  RETAIN_LEGAL_DEFENSE: "Retained (Legal Hold Art. 17(3)(e))",
  EXPORT_WITH_REDACTION: "Export With 3rd-Party Redaction",
};

export const CATEGORY_LABELS: Record<RecordCategory, string> = {
  crm_profile: "CRM Customer Profile",
  marketing_profile: "Marketing Consent & Segments",
  analytics_events: "Product Telemetry Events",
  support_chat: "Support Ticket Transcript",
  tax_invoice_ledger: "Statutory Tax Invoice Ledger",
  statutory_payroll: "Statutory Payroll Record",
  active_legal_hold: "Active Legal Hold",
  open_chargeback: "Open Payment Chargeback",
};

export const VERIFICATION_LABELS: Record<VerificationMethod, string> = {
  pending: "Unverified (Gate Locked)",
  signed_portal_session: "Signed Account Portal Session",
  government_id_check: "Verified ID Document Match",
  dkim_verified_email: "DKIM-Verified Domain Email",
};
