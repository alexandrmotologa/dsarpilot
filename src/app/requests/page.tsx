"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import {
  CheckCircle2,
  FilePlus2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { ActionLoader } from "@/components/shared/ActionLoader";
import { RedactionDiff } from "@/components/shared/RedactionDiff";
import { SlaBadge } from "@/components/shared/SlaBadge";
import { evaluateSla } from "@/lib/domain/sla";
import { useWorkspace } from "@/lib/storage/store";
import {
  CATEGORY_LABELS,
  REQUEST_TYPE_LABELS,
  VERDICT_LABELS,
  type DsarRequestType,
  type RetentionVerdict,
  type SystemDumpSource,
  type SystemSourceFormat,
  type SystemType,
  type VerificationMethod,
} from "@/lib/storage/types";
import {
  MAX_TRANSCRIPT_CHARS,
  MAX_UPLOAD_BYTES,
} from "@/lib/utils/constants";

type VerdictFilter =
  | "ALL"
  | "ELIGIBLE_FOR_ERASURE"
  | "RETAINED"
  | "EXPORT_WITH_REDACTION";

const SAMPLE_MULTI_SYSTEM = {
  subjectName: "Nadia Moraru",
  subjectEmail: "nadia.moraru@civictech.md",
  subjectPhone: "+373 68 910 224",
  subjectIban: "MD24AG000225100013104168",
  customerId: "cust_4480",
  crmCsv: `customer_id,full_name,email,phone,category,created_at
cust_4480,Nadia Moraru,nadia.moraru@civictech.md,+373 68 910 224,crm_profile,2024-05-11
cust_4480,Nadia Moraru,nadia.moraru@civictech.md,+373 68 910 224,marketing_profile,2025-01-12`,
  billingCsv: `invoice_number,customer_id,iban,amount_eur,category,invoice_date
INV-2025-4480,cust_4480,MD24AG000225100013104168,640.00,tax_invoice_ledger,2025-02-14`,
  supportTxt: `[Ticket #ZD-6120] Date: 2026-04-02 | Account: cust_4480
Customer: Nadia Moraru (nadia.moraru@civictech.md) asked about SEPA refund status for IBAN MD24AG000225100013104168.
Agent: Victor Rusu (victor.rusu@northwind-support.eu, +373 69 777 321) escalated to compliance@northwind-support.eu.`,
};

function WorkbenchContent() {
  const searchParams = useSearchParams();
  const {
    workspace,
    selectedRequestId,
    setSelectedRequestId,
    createDsarRequest,
    appendSourceToRequest,
    verifySubjectIdentity,
    approveDpoSignoff,
    pushToast,
  } = useWorkspace();

  const [showIntake, setShowIntake] = useState(
    () => searchParams.get("intake") === "1"
  );
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>("ALL");
  const [selectedRecordId, setSelectedRecordId] = useState<string>("");
  const [dpoReviewerDraft, setDpoReviewerDraft] = useState<string | null>(null);
  const [dpoNotes, setDpoNotes] = useState("");
  const [appendSystemType, setAppendSystemType] = useState<SystemType>("BILLING");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // New DSAR Intake form fields (starts clean)
  const [requestType, setRequestType] = useState<DsarRequestType>(
    "HYBRID_ACCESS_ERASURE"
  );
  const [subjectName, setSubjectName] = useState("");
  const [subjectEmail, setSubjectEmail] = useState("");
  const [subjectPhone, setSubjectPhone] = useState("");
  const [subjectIban, setSubjectIban] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [intakeDate, setIntakeDate] = useState(
    () => workspace.updatedAt.slice(0, 10)
  );
  const [verificationMethod, setVerificationMethod] =
    useState<VerificationMethod>("signed_portal_session");

  const [crmDump, setCrmDump] = useState("");
  const [billingDump, setBillingDump] = useState("");
  const [supportDump, setSupportDump] = useState("");
  const [uploadedSources, setUploadedSources] = useState<SystemDumpSource[]>(
    []
  );

  const activeRequest = useMemo(
    () =>
      workspace.requests.find((r) => r.id === selectedRequestId) ??
      workspace.requests[0],
    [selectedRequestId, workspace.requests]
  );

  const activeSla = useMemo(
    () =>
      activeRequest
        ? evaluateSla(activeRequest, workspace.policy, workspace.updatedAt)
        : null,
    [activeRequest, workspace.policy, workspace.updatedAt]
  );

  const filteredRecords = useMemo(() => {
    if (!activeRequest) return [];
    return activeRequest.records.filter((rec) => {
      if (verdictFilter === "ALL") return true;
      if (verdictFilter === "RETAINED") {
        return (
          rec.retentionVerdict === "RETAIN_STATUTORY_TAX" ||
          rec.retentionVerdict === "RETAIN_LEGAL_DEFENSE"
        );
      }
      return rec.retentionVerdict === verdictFilter;
    });
  }, [activeRequest, verdictFilter]);

  const activeRecord = useMemo(() => {
    if (!activeRequest) return null;
    return (
      filteredRecords.find((r) => r.id === selectedRecordId) ??
      filteredRecords.find((r) => r.thirdPartyTokensCount > 0) ??
      filteredRecords[0] ??
      null
    );
  }, [activeRequest, filteredRecords, selectedRecordId]);

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    systemType: SystemType
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > MAX_UPLOAD_BYTES) {
      pushToast("error", `${file.name} exceeds the 4 MB system export cap.`);
      return;
    }

    const ext = file.name.split(".").pop()?.toLowerCase() ?? "txt";
    const format: SystemSourceFormat =
      ext === "csv" ? "csv" : ext === "json" ? "json" : "txt";

    const rawText = await file.text();
    const trimmed = rawText.slice(0, MAX_TRANSCRIPT_CHARS);
    if (rawText.length > MAX_TRANSCRIPT_CHARS) {
      pushToast(
        "info",
        `${file.name} truncated to ${MAX_TRANSCRIPT_CHARS.toLocaleString()} characters per cleanroom guardrail.`
      );
    }

    const source: SystemDumpSource = {
      id: `src_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: file.name,
      systemType,
      format,
      rawContent: trimmed,
      charCount: trimmed.length,
      uploadedAt: new Date().toISOString(),
    };

    setUploadedSources((prev) => [
      ...prev.filter((s) => s.systemType !== systemType),
      source,
    ]);
    pushToast("success", `Loaded ${file.name} (${trimmed.length} chars).`);
  };

  const handleLoadSampleIntake = () => {
    setSubjectName(SAMPLE_MULTI_SYSTEM.subjectName);
    setSubjectEmail(SAMPLE_MULTI_SYSTEM.subjectEmail);
    setSubjectPhone(SAMPLE_MULTI_SYSTEM.subjectPhone);
    setSubjectIban(SAMPLE_MULTI_SYSTEM.subjectIban);
    setCustomerId(SAMPLE_MULTI_SYSTEM.customerId);
    setCrmDump(SAMPLE_MULTI_SYSTEM.crmCsv);
    setBillingDump(SAMPLE_MULTI_SYSTEM.billingCsv);
    setSupportDump(SAMPLE_MULTI_SYSTEM.supportTxt);
    setUploadedSources([]);
    pushToast("info", "Populated intake form with sample CRM, Billing, and Support exports.");
  };

  const handleIntakeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectName.trim() || !subjectEmail.trim()) {
      pushToast("error", "Subject name and email are required.");
      return;
    }

    const nowIso = new Date().toISOString();
    const sources: SystemDumpSource[] = [...uploadedSources];

    if (crmDump.trim()) {
      sources.push({
        id: `src_crm_${Date.now()}`,
        name: "crm_paste_export.csv",
        systemType: "CRM",
        format: crmDump.trim().startsWith("{") || crmDump.trim().startsWith("[") ? "json" : "csv",
        rawContent: crmDump.slice(0, MAX_TRANSCRIPT_CHARS),
        charCount: Math.min(crmDump.length, MAX_TRANSCRIPT_CHARS),
        uploadedAt: nowIso,
      });
    }
    if (billingDump.trim()) {
      sources.push({
        id: `src_bill_${Date.now()}`,
        name: "billing_paste_export.csv",
        systemType: "BILLING",
        format: billingDump.trim().startsWith("{") || billingDump.trim().startsWith("[") ? "json" : "csv",
        rawContent: billingDump.slice(0, MAX_TRANSCRIPT_CHARS),
        charCount: Math.min(billingDump.length, MAX_TRANSCRIPT_CHARS),
        uploadedAt: nowIso,
      });
    }
    if (supportDump.trim()) {
      sources.push({
        id: `src_sup_${Date.now()}`,
        name: "support_paste_threads.txt",
        systemType: "SUPPORT",
        format: supportDump.trim().startsWith("{") || supportDump.trim().startsWith("[") ? "json" : "txt",
        rawContent: supportDump.slice(0, MAX_TRANSCRIPT_CHARS),
        charCount: Math.min(supportDump.length, MAX_TRANSCRIPT_CHARS),
        uploadedAt: nowIso,
      });
    }

    if (sources.length === 0) {
      pushToast(
        "error",
        "Upload or paste at least one system export (CRM, Billing, or Support)."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await createDsarRequest({
        requestType,
        subjectName,
        subjectEmail,
        subjectPhone,
        subjectIban,
        customerId,
        intakeDate,
        identityVerified: verificationMethod !== "pending",
        verificationMethod,
        sources,
      });
      setShowIntake(false);
      setSubjectName("");
      setSubjectEmail("");
      setSubjectPhone("");
      setSubjectIban("");
      setCustomerId("");
      setCrmDump("");
      setBillingDump("");
      setSupportDump("");
      setUploadedSources([]);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAppendExport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeRequest) return;

    if (file.size > MAX_UPLOAD_BYTES) {
      pushToast("error", `${file.name} exceeds the 4 MB system export cap.`);
      return;
    }

    const ext = file.name.split(".").pop()?.toLowerCase() ?? "txt";
    const format: SystemSourceFormat =
      ext === "csv" ? "csv" : ext === "json" ? "json" : "txt";

    const rawText = await file.text();
    const trimmed = rawText.slice(0, MAX_TRANSCRIPT_CHARS);
    if (rawText.length > MAX_TRANSCRIPT_CHARS) {
      pushToast(
        "info",
        `${file.name} truncated to ${MAX_TRANSCRIPT_CHARS.toLocaleString()} characters per cleanroom guardrail.`
      );
    }

    await appendSourceToRequest(activeRequest.id, {
      id: `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      systemType: appendSystemType,
      format,
      rawContent: trimmed,
      charCount: trimmed.length,
      uploadedAt: new Date().toISOString(),
    });
  };

  const handleDpoApprove = async () => {
    if (!activeRequest) return;
    setIsSubmitting(true);
    try {
      const effectiveReviewer =
        dpoReviewerDraft ??
        (activeRequest.dpoReviewer || workspace.policy.dpoDefaultReviewer);
      await approveDpoSignoff(activeRequest.id, effectiveReviewer, dpoNotes);
    } finally {
      setIsSubmitting(false);
    }
  };

  const verdictBadgeClass = (verdict: RetentionVerdict) => {
    if (verdict === "RETAIN_STATUTORY_TAX") {
      return "border-[#BBF7D0] bg-[#DCFCE7] text-[#15803D]";
    }
    if (verdict === "RETAIN_LEGAL_DEFENSE") {
      return "border-[#FCD34D] bg-[#FEF3C7] text-[#92400E]";
    }
    if (verdict === "EXPORT_WITH_REDACTION") {
      return "border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]";
    }
    return "border-[#CBD5E1] bg-[#F8FAFC] text-[#1E293B]";
  };

  return (
    <div className="space-y-6">
      {/* Header & Case Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5E4] pb-4">
        <div>
          <h1 className="text-[clamp(1.375rem,2vw,1.875rem)] font-semibold tracking-tight text-[#1E293B]">
            Discovery, Retention &amp; Redaction Workbench
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Inspect matched records, statutory exemptions, and third-party PII redaction diffs before DPO sign-off.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowIntake((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0F172A] active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>{showIntake ? "Hide Intake Form" : "New DSAR Intake"}</span>
        </button>
      </div>

      {/* Collapsible Clean Intake Form */}
      {showIntake && (
        <section
          aria-label="New DSAR intake form"
          className="rounded-lg border border-[#D6D3D1] bg-white p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5E4] pb-3">
            <h2 className="text-base font-semibold text-[#1E293B]">
              Ingest Data Subject Request &amp; System Exports
            </h2>
            <button
              type="button"
              onClick={handleLoadSampleIntake}
              className="rounded border border-[#D6D3D1] bg-[#FAFAF9] px-3 py-1.5 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0"
            >
              Load Sample Multi-System Export
            </button>
          </div>

          <form onSubmit={handleIntakeSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="intake-type" className="block text-xs font-medium text-[#1E293B]">
                  GDPR Request Scope
                </label>
                <select
                  id="intake-type"
                  value={requestType}
                  onChange={(e) => setRequestType(e.target.value as DsarRequestType)}
                  className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
                >
                  <option value="HYBRID_ACCESS_ERASURE">Art. 15 Access + Art. 17 Erasure</option>
                  <option value="ART_15_ACCESS">GDPR Art. 15 Access Only</option>
                  <option value="ART_17_ERASURE">GDPR Art. 17 Erasure Only</option>
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="intake-name" className="block text-xs font-medium text-[#1E293B]">
                  Data Subject Full Name
                </label>
                <input
                  id="intake-name"
                  type="text"
                  required
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  placeholder="Nadia Moraru"
                  className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="intake-email" className="block text-xs font-medium text-[#1E293B]">
                  Verified / Requesting Email
                </label>
                <input
                  id="intake-email"
                  type="email"
                  required
                  value={subjectEmail}
                  onChange={(e) => setSubjectEmail(e.target.value)}
                  placeholder="nadia@example.eu"
                  className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="intake-phone" className="block text-xs font-medium text-[#1E293B]">
                  Subject Phone (Optional)
                </label>
                <input
                  id="intake-phone"
                  type="text"
                  value={subjectPhone}
                  onChange={(e) => setSubjectPhone(e.target.value)}
                  placeholder="+373 68 910 224"
                  className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="intake-iban" className="block text-xs font-medium text-[#1E293B]">
                  Subject IBAN (Optional)
                </label>
                <input
                  id="intake-iban"
                  type="text"
                  value={subjectIban}
                  onChange={(e) => setSubjectIban(e.target.value)}
                  placeholder="MD24AG000225100013104168"
                  className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="intake-verification" className="block text-xs font-medium text-[#1E293B]">
                  Identity Verification Status
                </label>
                <select
                  id="intake-verification"
                  value={verificationMethod}
                  onChange={(e) =>
                    setVerificationMethod(e.target.value as VerificationMethod)
                  }
                  className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
                >
                  <option value="signed_portal_session">Signed Account Portal Session (Verified)</option>
                  <option value="dkim_verified_email">DKIM-Verified Domain Email (Verified)</option>
                  <option value="government_id_check">Verified ID Document Match (Verified)</option>
                  <option value="pending">Unverified (Hold at Gate)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="space-y-1.5 rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="crm-dump" className="text-xs font-semibold text-[#1E293B]">
                    CRM Export (CSV / JSON)
                  </label>
                  <label className="inline-flex items-center gap-1 rounded border border-[#D6D3D1] bg-white px-2 py-1 text-[11px] font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>Upload File</span>
                    <input
                      type="file"
                      accept=".csv,.json,.txt"
                      className="sr-only"
                      onChange={(e) => handleFileUpload(e, "CRM")}
                    />
                  </label>
                </div>
                <textarea
                  id="crm-dump"
                  rows={4}
                  value={crmDump}
                  onChange={(e) => setCrmDump(e.target.value)}
                  placeholder="Paste CRM CSV rows or upload file (max 4 MB)"
                  className="w-full rounded border border-[#78716C] bg-white p-2 font-mono text-xs text-[#1E293B]"
                />
              </div>

              <div className="space-y-1.5 rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="billing-dump" className="text-xs font-semibold text-[#1E293B]">
                    Billing / Tax Invoices (CSV / JSON)
                  </label>
                  <label className="inline-flex items-center gap-1 rounded border border-[#D6D3D1] bg-white px-2 py-1 text-[11px] font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>Upload File</span>
                    <input
                      type="file"
                      accept=".csv,.json,.txt"
                      className="sr-only"
                      onChange={(e) => handleFileUpload(e, "BILLING")}
                    />
                  </label>
                </div>
                <textarea
                  id="billing-dump"
                  rows={4}
                  value={billingDump}
                  onChange={(e) => setBillingDump(e.target.value)}
                  placeholder="Paste invoice ledger CSV or upload file"
                  className="w-full rounded border border-[#78716C] bg-white p-2 font-mono text-xs text-[#1E293B]"
                />
              </div>

              <div className="space-y-1.5 rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="support-dump" className="text-xs font-semibold text-[#1E293B]">
                    Support Transcripts (TXT / JSON)
                  </label>
                  <label className="inline-flex items-center gap-1 rounded border border-[#D6D3D1] bg-white px-2 py-1 text-[11px] font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>Upload File</span>
                    <input
                      type="file"
                      accept=".txt,.md,.json,.csv"
                      className="sr-only"
                      onChange={(e) => handleFileUpload(e, "SUPPORT")}
                    />
                  </label>
                </div>
                <textarea
                  id="support-dump"
                  rows={4}
                  value={supportDump}
                  onChange={(e) => setSupportDump(e.target.value)}
                  placeholder="Paste Zendesk/Slack threads containing 3rd-party PII"
                  className="w-full rounded border border-[#78716C] bg-white p-2 font-mono text-xs text-[#1E293B]"
                />
              </div>
            </div>

            {uploadedSources.length > 0 && (
              <p className="text-xs text-[#15803D]">
                Attached files:{" "}
                {uploadedSources.map((s) => `${s.name} (${s.systemType})`).join(", ")}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                <label htmlFor="intake-date" className="text-xs font-medium text-[#475569]">
                  Intake Date (T0):
                </label>
                <input
                  id="intake-date"
                  type="date"
                  value={intakeDate}
                  onChange={(e) => setIntakeDate(e.target.value)}
                  className="rounded border border-[#78716C] bg-white px-2 py-1 font-mono text-xs text-[#1E293B]"
                />
              </div>

              <div className="flex items-center gap-2">
                {isSubmitting && <ActionLoader label="Running discovery..." />}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded bg-[#1E293B] px-4 py-2 text-xs font-medium text-white hover:bg-[#0F172A] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Run Discovery &amp; PII Scrubbing
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Active Case Selector */}
      {activeRequest && activeSla && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E7E5E4] bg-white p-4">
            <div className="flex flex-wrap items-center gap-3 min-w-0">
              <label
                htmlFor="workbench-case-select"
                className="text-xs font-semibold text-[#475569] whitespace-nowrap shrink-0"
              >
                Active Case:
              </label>
              <select
                id="workbench-case-select"
                value={activeRequest.id}
                onChange={(e) => {
                  setSelectedRequestId(e.target.value);
                  setSelectedRecordId("");
                  setDpoReviewerDraft(null);
                }}
                className="rounded border border-[#78716C] bg-white px-3 py-1.5 text-sm font-medium text-[#1E293B]"
              >
                {workspace.requests.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.referenceCode} — {r.subjectName} ({REQUEST_TYPE_LABELS[r.requestType]})
                  </option>
                ))}
              </select>
              <SlaBadge health={activeSla.health} label={activeSla.label} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeRequest.status !== "COMPLETED" && (
                <div className="flex items-center gap-1.5">
                  <label htmlFor="append-system-type" className="sr-only">
                    Additional export system type
                  </label>
                  <select
                    id="append-system-type"
                    value={appendSystemType}
                    onChange={(e) =>
                      setAppendSystemType(e.target.value as SystemType)
                    }
                    className="rounded border border-[#78716C] bg-white px-2 py-1 text-xs text-[#1E293B]"
                  >
                    <option value="CRM">CRM</option>
                    <option value="BILLING">Billing</option>
                    <option value="SUPPORT">Support</option>
                    <option value="TELEMETRY">Telemetry</option>
                  </select>
                  <label className="inline-flex items-center gap-1 rounded border border-[#D6D3D1] bg-[#FAFAF9] px-2.5 py-1 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>Attach Export</span>
                    <input
                      type="file"
                      accept=".csv,.json,.txt,.md"
                      className="sr-only"
                      onChange={handleAppendExport}
                    />
                  </label>
                </div>
              )}

              {activeRequest.redactionSummary.verifiedZeroLeaks ? (
                <span className="inline-flex items-center gap-1.5 rounded border border-[#86EFAC] bg-[#DCFCE7] px-2.5 py-1 text-xs font-medium text-[#15803D] whitespace-nowrap shrink-0">
                  <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Zero Foreign PII Leaks Verified</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded border border-[#FCA5A5] bg-[#FEE2E2] px-2.5 py-1 text-xs font-medium text-[#991B1B] whitespace-nowrap shrink-0">
                  <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>Unredacted Third-Party PII Detected</span>
                </span>
              )}
            </div>
          </div>

          {/* Identity Gate Banner */}
          {!activeRequest.identityVerified && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-4"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Lock className="mt-0.5 h-4 w-4 text-[#991B1B] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-[#991B1B]">
                    Identity Verification Gate Locked
                  </p>
                  <p className="text-xs text-[#7F1D1D]">
                    Art. 15 export download, Art. 17 erasure execution, and DPO completion remain blocked until subject identity is confirmed.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  verifySubjectIdentity(activeRequest.id, "signed_portal_session")
                }
                className="rounded bg-[#991B1B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#7F1D1D] cursor-pointer whitespace-nowrap shrink-0"
              >
                Verify Subject Identity
              </button>
            </div>
          )}

          {/* Split View: Discovered Records + Redaction Diff Viewer */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="min-w-0 lg:col-span-5 space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["ALL", `All (${activeRequest.records.length})`],
                    ["ELIGIBLE_FOR_ERASURE", `Erase (${activeRequest.redactionSummary.erasableCount})`],
                    [
                      "RETAINED",
                      `Retain (${activeRequest.redactionSummary.taxRetentionCount + activeRequest.redactionSummary.legalHoldCount})`,
                    ],
                    [
                      "EXPORT_WITH_REDACTION",
                      `Redacted (${activeRequest.redactionSummary.exportWithRedactionCount})`,
                    ],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setVerdictFilter(key)}
                    className={`rounded border px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                      verdictFilter === key
                        ? "border-[#1E293B] bg-[#1E293B] text-white"
                        : "border-[#D6D3D1] bg-white text-[#475569] hover:text-[#1E293B]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                tabIndex={0}
                aria-label="Discovered records list"
                className="divide-y divide-[#E7E5E4] rounded-lg border border-[#E7E5E4] bg-white max-h-[540px] overflow-y-auto"
              >
                {filteredRecords.map((rec) => {
                  const selected = activeRecord?.id === rec.id;
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => setSelectedRecordId(rec.id)}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer block ${
                        selected ? "bg-[#F5F5F4]" : "bg-white hover:bg-[#FAFAF9]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#1E293B] truncate">
                          {rec.summary}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${verdictBadgeClass(rec.retentionVerdict)}`}
                        >
                          {VERDICT_LABELS[rec.retentionVerdict]}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
                        <span>
                          {CATEGORY_LABELS[rec.category]} · {rec.legalBasis}
                        </span>
                        <span className="font-mono tabular-nums">
                          {rec.recordDate}
                          {rec.purged ? " · Purged" : ""}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="min-w-0 lg:col-span-7 space-y-4">
              {activeRecord ? (
                <>
                  <div className="rounded-lg border border-[#E7E5E4] bg-white p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#1E293B]">
                        Classification &amp; Legal Justification
                      </h2>
                      <span
                        className={`rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${verdictBadgeClass(activeRecord.retentionVerdict)}`}
                      >
                        {VERDICT_LABELS[activeRecord.retentionVerdict]}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] leading-relaxed">
                      {activeRecord.retentionReason}
                    </p>
                    <p className="font-mono text-[11px] text-[#475569]">
                      Matched via: {activeRecord.matchedIdentifiers.join(", ")}
                    </p>
                  </div>

                  <RedactionDiff
                    record={activeRecord}
                    subjectEmail={activeRequest.subjectEmail}
                  />
                </>
              ) : (
                <div className="rounded-lg border border-[#E7E5E4] bg-white p-6 text-sm text-[#475569]">
                  Select a discovered record to inspect its classification and redaction diff.
                </div>
              )}

              {/* DPO Sign-Off Gate */}
              <div className="rounded-lg border border-[#D6D3D1] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#1E293B]">
                    DPO Fulfillment Sign-Off &amp; Art. 17 Purge Gate
                  </h2>
                  {activeRequest.dpoSignoff && (
                    <span className="inline-flex items-center gap-1 rounded bg-[#DCFCE7] px-2 py-0.5 text-xs font-medium text-[#15803D] whitespace-nowrap shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Sealed by {activeRequest.dpoReviewer}</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="dpo-reviewer-input"
                      className="block text-xs font-medium text-[#1E293B]"
                    >
                      DPO Reviewer
                    </label>
                    <input
                      id="dpo-reviewer-input"
                      type="text"
                      value={
                        dpoReviewerDraft ??
                        (activeRequest.dpoReviewer ||
                          workspace.policy.dpoDefaultReviewer)
                      }
                      onChange={(e) => setDpoReviewerDraft(e.target.value)}
                      className="w-full rounded border border-[#78716C] bg-white px-3 py-1.5 text-xs text-[#1E293B]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="dpo-notes-input"
                      className="block text-xs font-medium text-[#1E293B]"
                    >
                      Sign-Off Rationale
                    </label>
                    <input
                      id="dpo-notes-input"
                      type="text"
                      value={dpoNotes}
                      onChange={(e) => setDpoNotes(e.target.value)}
                      placeholder={activeRequest.dpoNotes || "Optional audit note"}
                      className="w-full rounded border border-[#78716C] bg-white px-3 py-1.5 text-xs text-[#1E293B]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-xs text-[#475569]">
                    {activeRequest.requestType === "ART_15_ACCESS"
                      ? `Art. 15 Access Only: discloses ${activeRequest.redactionSummary.totalRecords} record(s) with zero deletions.`
                      : `Purges ${
                          activeRequest.requestType === "HYBRID_ACCESS_ERASURE"
                            ? activeRequest.redactionSummary.erasableCount +
                              activeRequest.redactionSummary.exportWithRedactionCount
                            : activeRequest.redactionSummary.erasableCount
                        } non-exempt record(s) while retaining ${
                          activeRequest.redactionSummary.taxRetentionCount +
                          activeRequest.redactionSummary.legalHoldCount
                        } protected record(s).`}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href="/deliverables"
                      className="rounded border border-[#D6D3D1] bg-white px-3 py-2 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] whitespace-nowrap shrink-0"
                    >
                      Open Deliverables
                    </Link>
                    <button
                      type="button"
                      disabled={
                        isSubmitting ||
                        !activeRequest.identityVerified ||
                        activeRequest.dpoSignoff
                      }
                      onClick={handleDpoApprove}
                      className="rounded bg-[#15803D] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#166534] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {activeRequest.dpoSignoff
                        ? "Fulfilled & Sealed"
                        : "Approve DPO Sign-Off & Seal"}
                    </button>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

export default function WorkbenchPage() {
  return (
    <Suspense
      fallback={
        <div className="py-8 text-sm text-[#475569]">
          Loading redaction workbench...
        </div>
      }
    >
      <WorkbenchContent />
    </Suspense>
  );
}
