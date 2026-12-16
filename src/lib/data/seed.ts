import { discoverSubjectRecords } from "@/lib/domain/discovery";
import { calculateDueDate } from "@/lib/domain/sla";
import type {
  AuditLogEntry,
  DsarRequest,
  DsarWorkspaceState,
  OutboxMessage,
  RetentionPolicyConfig,
  SystemDumpSource,
} from "@/lib/storage/types";

export const DEFAULT_POLICY: RetentionPolicyConfig = {
  taxRetentionYears: 7,
  payrollRetentionYears: 5,
  defaultSlaDays: 30,
  dueSoonThresholdDays: 10,
  criticalThresholdDays: 3,
  redactionPrefix: "REDACTED_THIRD_PARTY",
  scrubThirdPartyNames: true,
  scrubThirdPartyIbans: true,
  dpoDefaultReviewer: "Clara Stoica, CIPP/E (DPO)",
  controllerName: "Northwind Commerce S.R.L.",
  controllerEmail: "privacy@northwind-commerce.eu",
};

function daysOffsetIso(daysFromNow: number, anchorIso: string): string {
  const baseMs = Date.parse(`${anchorIso.slice(0, 10)}T00:00:00.000Z`);
  const utc = Number.isNaN(baseMs) ? Date.UTC(2026, 11, 16) : baseMs;
  return new Date(utc + daysFromNow * 86_400_000).toISOString().slice(0, 10);
}

const ELENA_CRM_CSV = `customer_id,full_name,email,phone,category,created_at,segment,notes
cust_9042,Elena Ionescu,elena.ionescu@nordicmail.eu,+40 721 550 112,crm_profile,2023-03-14,enterprise_eu,Primary account profile verified
cust_9042,Elena Ionescu,elena.ionescu@nordicmail.eu,+40 721 550 112,marketing_profile,2024-01-19,newsletter_opt_in,Product release digest subscriber
cust_9042,Elena Ionescu,elena.ionescu@nordicmail.eu,+40 721 550 112,marketing_profile,2024-08-05,webinar_leads,GDPR Summit attendee record
cust_9042,Elena Ionescu,elena.ionescu@nordicmail.eu,+40 721 550 112,marketing_profile,2025-02-11,loyalty_tier,Referral campaign tag
cust_1190,Radu Marinescu,radu.marinescu@partner-logistics.ro,+40 744 210 990,crm_profile,2024-06-01,smb_ro,Unrelated customer row`;

const ELENA_BILLING_CSV = `invoice_number,customer_id,iban,amount_eur,vat_eur,category,invoice_date,status
INV-2024-1104,cust_9042,RO49AAAA1B31007593840000,1420.00,270.00,tax_invoice_ledger,2024-04-12,PAID
INV-2025-0388,cust_9042,RO49AAAA1B31007593840000,1680.00,319.20,tax_invoice_ledger,2025-01-25,PAID
INV-2026-0092,cust_9042,RO49AAAA1B31007593840000,980.00,186.20,tax_invoice_ledger,2026-02-18,PAID
INV-2024-9910,cust_1190,RO11BBBB2C44001122334455,410.00,77.90,tax_invoice_ledger,2024-05-03,PAID`;

const ELENA_SUPPORT_TXT = `[Ticket #ZD-8821] Date: 2025-11-04 | Account: cust_9042
Customer: Elena Ionescu (elena.ionescu@nordicmail.eu) requested VAT invoice copy.
Agent: Andrei Popa (andrei.popa@northwind-support.eu) replied with billing PDF and copied finance reviewer finance.audit@northwind-support.eu.
---
[Ticket #ZD-9014] Date: 2026-01-19 | Account: cust_9042
Elena Ionescu (elena.ionescu@nordicmail.eu, phone +40 721 550 112) reported a shared workspace invite sent by mistake to colin.baker@external-agency.co.uk.
Agent: Mara Dinu (mara.dinu@northwind-support.eu) revoked the invite and notified security.triage@northwind-support.eu.`;

const ELENA_TELEMETRY_JSON = JSON.stringify(
  {
    records: [
      {
        event_id: "evt_01",
        customerId: "cust_9042",
        category: "analytics_events",
        createdAt: "2025-09-12",
        summary: "Session login from Bucharest EU node",
      },
      {
        event_id: "evt_02",
        customerId: "cust_9042",
        category: "analytics_events",
        createdAt: "2025-10-02",
        summary: "Exported quarterly CSV report",
      },
      {
        event_id: "evt_03",
        customerId: "cust_9042",
        category: "analytics_events",
        createdAt: "2025-11-28",
        summary: "Updated MFA hardware security key",
      },
      {
        event_id: "evt_04",
        customerId: "cust_9042",
        category: "analytics_events",
        createdAt: "2026-01-08",
        summary: "Viewed billing preferences",
      },
      {
        event_id: "evt_05",
        customerId: "cust_9042",
        category: "analytics_events",
        createdAt: "2026-03-19",
        summary: "Opened account privacy preferences",
      },
    ],
  },
  null,
  2
);

const MARCUS_CRM_CSV = `customer_id,full_name,email,phone,category,created_at,status
cust_7718,Marcus Vance,m.vance@fintech-ops.de,+49 170 441 8820,crm_profile,2024-07-02,active
cust_7718,Marcus Vance,m.vance@fintech-ops.de,+49 170 441 8820,marketing_profile,2024-09-10,opt_out
cust_7718,Marcus Vance,m.vance@fintech-ops.de,+49 170 441 8820,open_chargeback,2026-10-22,OPEN_DISPUTE`;

const MARCUS_BILLING_CSV = `invoice_number,customer_id,amount_eur,category,invoice_date,status
INV-2025-7701,cust_7718,2200.00,tax_invoice_ledger,2025-08-14,PAID
CBK-2026-0041,cust_7718,890.00,open_chargeback,2026-10-22,OPEN_DISPUTE`;

const SORINA_CRM_CSV = `customer_id,full_name,email,phone,category,created_at
cust_5512,Sorina Rusu,sorina.rusu@atelier-md.org,+373 69 402 118,crm_profile,2020-02-10`;

const SORINA_BILLING_CSV = `invoice_number,customer_id,amount_eur,category,invoice_date,status
INV-2020-0112,cust_5512,540.00,tax_invoice_ledger,2020-03-11,PAID
INV-2025-0449,cust_5512,780.00,tax_invoice_ledger,2025-04-20,PAID`;

const SORINA_SUPPORT_TXT = `[Ticket #ZD-5120] Date: 2025-05-18 | Account: cust_5512
Customer: Sorina Rusu (sorina.rusu@atelier-md.org) asked about regional VAT rate.
Agent: Tudor Cebotari (tudor.cebotari@northwind-support.eu) attached tax schedule and CC'd billing.desk@northwind-support.eu.`;

const DANIEL_CRM_CSV = `customer_id,full_name,email,category,created_at
cust_3309,Daniel Kovacs,daniel.kovacs@danubepay.hu,crm_profile,2024-02-01
cust_3309,Daniel Kovacs,daniel.kovacs@danubepay.hu,marketing_profile,2024-02-01`;

const DANIEL_BILLING_CSV = `invoice_number,customer_id,amount_eur,category,invoice_date,status
INV-2024-3309,cust_3309,1150.00,tax_invoice_ledger,2024-03-01,PAID`;

function buildSeedRequest(params: {
  id: string;
  referenceCode: string;
  requestType: DsarRequest["requestType"];
  subjectName: string;
  subjectEmail: string;
  subjectPhone: string;
  subjectIban: string;
  customerId: string;
  identityVerified: boolean;
  verificationMethod: DsarRequest["verificationMethod"];
  intakeOffsetDays: number;
  anchorIso: string;
  status: DsarRequest["status"];
  dpoSignoff: boolean;
  dpoNotes: string;
  sources: SystemDumpSource[];
  policy: RetentionPolicyConfig;
  markErasablePurged?: boolean;
}): DsarRequest {
  const intakeDate = daysOffsetIso(params.intakeOffsetDays, params.anchorIso);
  const dueDate = calculateDueDate(intakeDate, params.policy.defaultSlaDays, 0);
  const discovery = discoverSubjectRecords(
    {
      name: params.subjectName,
      email: params.subjectEmail,
      phone: params.subjectPhone,
      iban: params.subjectIban,
      customerId: params.customerId,
    },
    params.sources,
    params.requestType,
    params.policy,
    params.anchorIso
  );

  const records = params.markErasablePurged
    ? discovery.records.map((rec) =>
        rec.retentionVerdict === "ELIGIBLE_FOR_ERASURE"
          ? { ...rec, purged: true }
          : rec
      )
    : discovery.records;

  const nowIso = params.anchorIso;

  return {
    id: params.id,
    referenceCode: params.referenceCode,
    requestType: params.requestType,
    subjectName: params.subjectName,
    subjectEmail: params.subjectEmail,
    subjectPhone: params.subjectPhone,
    subjectIban: params.subjectIban,
    customerId: params.customerId,
    identityVerified: params.identityVerified,
    verificationMethod: params.verificationMethod,
    intakeDate,
    dueDate,
    extendedDays: 0,
    extensionJustification: "",
    status: params.status,
    dpoSignoff: params.dpoSignoff,
    dpoReviewer: params.dpoSignoff ? params.policy.dpoDefaultReviewer : "",
    dpoNotes: params.dpoNotes,
    sources: params.sources,
    records,
    redactionSummary: discovery.summary,
    responseLetter: "",
    aiEngine: "deterministic-fallback",
    createdAt: `${intakeDate}T09:15:00.000Z`,
    updatedAt: nowIso,
  };
}

export function createSeedWorkspace(
  workspaceId = "default-cleanroom",
  anchorIso: string = new Date().toISOString()
): DsarWorkspaceState {
  const policy = { ...DEFAULT_POLICY };
  const nowIso = anchorIso;

  const elenaSources: SystemDumpSource[] = [
    {
      id: "src_elena_crm",
      name: "crm_customers_export.csv",
      systemType: "CRM",
      format: "csv",
      rawContent: ELENA_CRM_CSV,
      charCount: ELENA_CRM_CSV.length,
      uploadedAt: nowIso,
    },
    {
      id: "src_elena_billing",
      name: "billing_invoices_2024_2026.csv",
      systemType: "BILLING",
      format: "csv",
      rawContent: ELENA_BILLING_CSV,
      charCount: ELENA_BILLING_CSV.length,
      uploadedAt: nowIso,
    },
    {
      id: "src_elena_support",
      name: "zendesk_support_threads.txt",
      systemType: "SUPPORT",
      format: "txt",
      rawContent: ELENA_SUPPORT_TXT,
      charCount: ELENA_SUPPORT_TXT.length,
      uploadedAt: nowIso,
    },
    {
      id: "src_elena_telemetry",
      name: "product_telemetry_events.json",
      systemType: "TELEMETRY",
      format: "json",
      rawContent: ELENA_TELEMETRY_JSON,
      charCount: ELENA_TELEMETRY_JSON.length,
      uploadedAt: nowIso,
    },
  ];

  const reqElena = buildSeedRequest({
    id: "req_elena_041",
    referenceCode: "DSAR-2026-041",
    requestType: "HYBRID_ACCESS_ERASURE",
    subjectName: "Elena Ionescu",
    subjectEmail: "elena.ionescu@nordicmail.eu",
    subjectPhone: "+40 721 550 112",
    subjectIban: "RO49AAAA1B31007593840000",
    customerId: "cust_9042",
    identityVerified: true,
    verificationMethod: "signed_portal_session",
    intakeOffsetDays: -28,
    anchorIso: nowIso,
    status: "DPO_REVIEW",
    dpoSignoff: false,
    dpoNotes:
      "3 tax invoices protected under 7-year accounting law; 5 third-party emails scrubbed from support tickets.",
    sources: elenaSources,
    policy,
  });

  const reqMarcus = buildSeedRequest({
    id: "req_marcus_042",
    referenceCode: "DSAR-2026-042",
    requestType: "ART_17_ERASURE",
    subjectName: "Marcus Vance",
    subjectEmail: "m.vance@fintech-ops.de",
    subjectPhone: "+49 170 441 8820",
    subjectIban: "",
    customerId: "cust_7718",
    identityVerified: false,
    verificationMethod: "pending",
    intakeOffsetDays: -23,
    anchorIso: nowIso,
    status: "IDENTITY_PENDING",
    dpoSignoff: false,
    dpoNotes:
      "Awaiting DKIM or signed portal identity confirmation. Open chargeback CBK-2026-0041 flagged for Art. 17(3)(e) hold.",
    sources: [
      {
        id: "src_marcus_crm",
        name: "crm_dach_accounts.csv",
        systemType: "CRM",
        format: "csv",
        rawContent: MARCUS_CRM_CSV,
        charCount: MARCUS_CRM_CSV.length,
        uploadedAt: nowIso,
      },
      {
        id: "src_marcus_billing",
        name: "billing_disputes_dach.csv",
        systemType: "BILLING",
        format: "csv",
        rawContent: MARCUS_BILLING_CSV,
        charCount: MARCUS_BILLING_CSV.length,
        uploadedAt: nowIso,
      },
    ],
    policy,
  });

  const reqSorina = buildSeedRequest({
    id: "req_sorina_039",
    referenceCode: "DSAR-2026-039",
    requestType: "ART_15_ACCESS",
    subjectName: "Sorina Rusu",
    subjectEmail: "sorina.rusu@atelier-md.org",
    subjectPhone: "+373 69 402 118",
    subjectIban: "",
    customerId: "cust_5512",
    identityVerified: true,
    verificationMethod: "dkim_verified_email",
    intakeOffsetDays: -11,
    anchorIso: nowIso,
    status: "DISCOVERY_COMPLETE",
    dpoSignoff: false,
    dpoNotes:
      "2020 invoice expires under 5-year retention schedule; remains retained under 7-year schedule.",
    sources: [
      {
        id: "src_sorina_crm",
        name: "crm_eea_eastern.csv",
        systemType: "CRM",
        format: "csv",
        rawContent: SORINA_CRM_CSV,
        charCount: SORINA_CRM_CSV.length,
        uploadedAt: nowIso,
      },
      {
        id: "src_sorina_billing",
        name: "billing_atelier_invoices.csv",
        systemType: "BILLING",
        format: "csv",
        rawContent: SORINA_BILLING_CSV,
        charCount: SORINA_BILLING_CSV.length,
        uploadedAt: nowIso,
      },
      {
        id: "src_sorina_support",
        name: "zendesk_sorina_thread.txt",
        systemType: "SUPPORT",
        format: "txt",
        rawContent: SORINA_SUPPORT_TXT,
        charCount: SORINA_SUPPORT_TXT.length,
        uploadedAt: nowIso,
      },
    ],
    policy,
  });

  const reqDaniel = buildSeedRequest({
    id: "req_daniel_031",
    referenceCode: "DSAR-2026-031",
    requestType: "ART_17_ERASURE",
    subjectName: "Daniel Kovacs",
    subjectEmail: "daniel.kovacs@danubepay.hu",
    subjectPhone: "",
    subjectIban: "",
    customerId: "cust_3309",
    identityVerified: true,
    verificationMethod: "government_id_check",
    intakeOffsetDays: -34,
    anchorIso: nowIso,
    status: "COMPLETED",
    dpoSignoff: true,
    dpoNotes:
      "CRM and marketing records purged; 2024 VAT invoice retained under Art. 17(3)(b).",
    sources: [
      {
        id: "src_daniel_crm",
        name: "crm_central_eu.csv",
        systemType: "CRM",
        format: "csv",
        rawContent: DANIEL_CRM_CSV,
        charCount: DANIEL_CRM_CSV.length,
        uploadedAt: nowIso,
      },
      {
        id: "src_daniel_billing",
        name: "billing_hu_ledger.csv",
        systemType: "BILLING",
        format: "csv",
        rawContent: DANIEL_BILLING_CSV,
        charCount: DANIEL_BILLING_CSV.length,
        uploadedAt: nowIso,
      },
    ],
    policy,
    markErasablePurged: true,
  });

  const auditLog: AuditLogEntry[] = [
    {
      id: "aud_01",
      timestamp: daysOffsetIso(-28, nowIso) + "T09:16:00.000Z",
      requestId: reqElena.id,
      actor: "SYSTEM",
      actorName: "Discovery Engine",
      action: "DISCOVERY_COMPLETED",
      summary:
        "Discovered 14 matching records for DSAR-2026-041 across CRM, Billing, Support, and Telemetry; protected 3 tax invoices and scrubbed 5 foreign emails.",
      minutesSaved: 85,
    },
    {
      id: "aud_02",
      timestamp: daysOffsetIso(-23, nowIso) + "T11:04:00.000Z",
      requestId: reqMarcus.id,
      actor: "SYSTEM",
      actorName: "Identity Gate",
      action: "VERIFICATION_LOCKED",
      summary:
        "DSAR-2026-042 held at Identity Verification Gate; open chargeback CBK-2026-0041 tagged RETAIN_LEGAL_DEFENSE (Art. 17(3)(e)).",
      minutesSaved: 30,
    },
    {
      id: "aud_03",
      timestamp: daysOffsetIso(-11, nowIso) + "T14:22:00.000Z",
      requestId: reqSorina.id,
      actor: "ANALYST",
      actorName: "Privacy Operations",
      action: "REDACTION_VERIFIED",
      summary:
        "Zero-leak check passed for DSAR-2026-039; 2 third-party emails redacted before Art. 15 access packet assembly.",
      minutesSaved: 45,
    },
    {
      id: "aud_04",
      timestamp: daysOffsetIso(-6, nowIso) + "T16:40:00.000Z",
      requestId: reqDaniel.id,
      actor: "DPO",
      actorName: policy.dpoDefaultReviewer,
      action: "DPO_SIGNOFF_SEALED",
      summary:
        "Signed Art. 17 Erasure Audit Certificate for DSAR-2026-031; purged 2 records and retained 1 statutory VAT invoice.",
      minutesSaved: 60,
    },
  ];

  const outbox: OutboxMessage[] = [
    {
      id: "out_01",
      timestamp: daysOffsetIso(-28, nowIso) + "T09:17:00.000Z",
      channel: "SLACK_DPO",
      recipient: "#privacy-dpo",
      subject: "[Critical SLA] DSAR-2026-041 ready for DPO sign-off",
      bodyPreview:
        "Elena Ionescu (Hybrid Art. 15 + Art. 17): 14 records discovered, 3 tax invoices retained under Art. 17(3)(b), 0 foreign PII leaks.",
      payloadJson: {
        referenceCode: "DSAR-2026-041",
        recordsDiscovered: reqElena.records.length,
        taxRetained: reqElena.redactionSummary.taxRetentionCount,
        thirdPartyScrubbed: reqElena.redactionSummary.thirdPartyTokensScrubbed,
      },
      deliveryStatus: "DISPATCHED",
      requestId: reqElena.id,
    },
    {
      id: "out_02",
      timestamp: daysOffsetIso(-6, nowIso) + "T16:41:00.000Z",
      channel: "SUBJECT_EMAIL",
      recipient: "daniel.kovacs@danubepay.hu",
      subject: "GDPR Art. 17 Erasure Completion Notice (DSAR-2026-031)",
      bodyPreview:
        "Confirmed erasure of CRM and marketing records; INV-2024-3309 retained under Art. 17(3)(b) fiscal retention law.",
      payloadJson: {
        referenceCode: "DSAR-2026-031",
        status: "COMPLETED",
      },
      deliveryStatus: "DISPATCHED",
      requestId: reqDaniel.id,
    },
  ];

  return {
    workspaceId,
    version: 1,
    policy,
    requests: [reqElena, reqMarcus, reqSorina, reqDaniel],
    auditLog,
    outbox,
    updatedAt: nowIso,
  };
}
