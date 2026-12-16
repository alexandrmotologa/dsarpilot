"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Lock,
  Printer,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { ActionLoader } from "@/components/shared/ActionLoader";
import { SlaBadge } from "@/components/shared/SlaBadge";
import { buildDeterministicGdprLetter } from "@/lib/ai/fallback";
import { evaluateSla } from "@/lib/domain/sla";
import { useWorkspace } from "@/lib/storage/store";
import {
  CATEGORY_LABELS,
  REQUEST_TYPE_LABELS,
  STATUS_LABELS,
  VERDICT_LABELS,
} from "@/lib/storage/types";
import { triggerBrowserDownload } from "@/lib/utils/download";

export default function DeliverablesPage() {
  const {
    workspace,
    selectedRequestId,
    setSelectedRequestId,
    draftGdprLetter,
    updateResponseLetterText,
    pushToast,
  } = useWorkspace();

  const [tone, setTone] = useState<"formal_eu" | "concise_plain">("formal_eu");
  const [isDrafting, setIsDrafting] = useState(false);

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

  const displayLetter = useMemo(() => {
    if (!activeRequest) return "";
    if (activeRequest.responseLetter.trim().length > 0) {
      return activeRequest.responseLetter;
    }
    return buildDeterministicGdprLetter({
      request: activeRequest,
      policy: workspace.policy,
      tone,
    });
  }, [activeRequest, tone, workspace.policy]);

  const art15PackageJson = useMemo(() => {
    if (!activeRequest) return "{}";
    const disclosedRecords = activeRequest.records.map((rec) => ({
      recordId: rec.id,
      system: rec.systemType,
      category: CATEGORY_LABELS[rec.category],
      recordDate: rec.recordDate,
      legalClassification: VERDICT_LABELS[rec.retentionVerdict],
      legalBasis: rec.legalBasis,
      retentionUntil: rec.retentionUntil,
      scrubbedPayload: rec.scrubbedText,
      thirdPartyTokensRedacted: rec.thirdPartyTokensCount,
    }));

    return JSON.stringify(
      {
        schema: "dsarpilot.art15.packet.v1",
        referenceCode: activeRequest.referenceCode,
        controller: workspace.policy.controllerName,
        subject: {
          name: activeRequest.subjectName,
          email: activeRequest.subjectEmail,
          customerId: activeRequest.customerId,
        },
        generatedAt: activeRequest.updatedAt,
        thirdPartyPiiVerification: {
          verifiedZeroForeignLeaks:
            activeRequest.redactionSummary.verifiedZeroLeaks,
          tokensScrubbed:
            activeRequest.redactionSummary.thirdPartyTokensScrubbed,
        },
        records: disclosedRecords,
      },
      null,
      2
    );
  }, [activeRequest, workspace.policy.controllerName]);

  const handleDraftLetter = async () => {
    if (!activeRequest) return;
    setIsDrafting(true);
    try {
      await draftGdprLetter(activeRequest.id, tone);
    } finally {
      setIsDrafting(false);
    }
  };

  const handleDownloadArt15 = () => {
    if (!activeRequest) return;
    if (activeRequest.requestType === "ART_17_ERASURE") {
      pushToast(
        "info",
        "Art. 15 export is not applicable for an Art. 17 Erasure-only request."
      );
      return;
    }
    if (!activeRequest.identityVerified) {
      pushToast(
        "error",
        "Art. 15 export is blocked until subject identity is verified."
      );
      return;
    }
    if (!activeRequest.redactionSummary.verifiedZeroLeaks) {
      pushToast(
        "error",
        "Export blocked: zero-leak third-party PII verification failed."
      );
      return;
    }
    triggerBrowserDownload(
      `${activeRequest.referenceCode.toLowerCase()}-art15-redacted.json`,
      art15PackageJson,
      "application/json;charset=utf-8"
    );
    pushToast("success", "Downloaded scrubbed Art. 15 JSON package.");
  };

  const handleCopyLetter = async () => {
    try {
      await navigator.clipboard.writeText(displayLetter);
      pushToast("success", "GDPR response letter copied to clipboard.");
    } catch {
      pushToast("error", "Clipboard write failed.");
    }
  };

  const handleDownloadCertificateMd = () => {
    if (!activeRequest) return;
    const taxRecords = activeRequest.records.filter(
      (r) => r.retentionVerdict === "RETAIN_STATUTORY_TAX"
    );
    const legalRecords = activeRequest.records.filter(
      (r) => r.retentionVerdict === "RETAIN_LEGAL_DEFENSE"
    );
    const erasedCount =
      activeRequest.requestType === "ART_15_ACCESS"
        ? 0
        : activeRequest.requestType === "HYBRID_ACCESS_ERASURE"
          ? activeRequest.redactionSummary.erasableCount +
            activeRequest.redactionSummary.exportWithRedactionCount
          : activeRequest.redactionSummary.erasableCount;

    const md = [
      `# GDPR Article 17 Erasure & Article 15 Fulfillment Certificate`,
      ``,
      `- **Reference Code**: ${activeRequest.referenceCode}`,
      `- **Data Controller**: ${workspace.policy.controllerName} (${workspace.policy.controllerEmail})`,
      `- **Data Subject**: ${activeRequest.subjectName} (${activeRequest.subjectEmail})`,
      `- **Request Scope**: ${REQUEST_TYPE_LABELS[activeRequest.requestType]}`,
      `- **Identity Verification**: ${activeRequest.identityVerified ? "Verified" : "Pending"}`,
      `- **Status**: ${STATUS_LABELS[activeRequest.status]}`,
      `- **DPO Signatory**: ${activeRequest.dpoReviewer || workspace.policy.dpoDefaultReviewer}`,
      ``,
      `## Disposition Summary`,
      `- Records Eligible / Purged for Erasure: ${erasedCount}`,
      `- Statutory Tax Retention Overrides (Art. 17(3)(b)): ${taxRecords.length}`,
      `- Legal Defense Holds (Art. 17(3)(e)): ${legalRecords.length}`,
      `- Third-Party PII Tokens Scrubbed (Art. 15(4)): ${activeRequest.redactionSummary.thirdPartyTokensScrubbed}`,
      ``,
      `## Statutory Exceptions Retained`,
      ...taxRecords.map(
        (r) => `- ${r.summary} | Retained until ${r.retentionUntil ?? "statutory expiry"} (${r.legalBasis})`
      ),
      ...legalRecords.map((r) => `- ${r.summary} | Legal Defense Hold (${r.legalBasis})`),
    ].join("\n");

    triggerBrowserDownload(
      `${activeRequest.referenceCode.toLowerCase()}-erasure-certificate.md`,
      md,
      "text/markdown;charset=utf-8"
    );
    pushToast("success", "Downloaded Markdown erasure audit certificate.");
  };

  if (!activeRequest || !activeSla) return null;

  const retainedRecords = activeRequest.records.filter(
    (r) =>
      r.retentionVerdict === "RETAIN_STATUTORY_TAX" ||
      r.retentionVerdict === "RETAIN_LEGAL_DEFENSE"
  );

  const certificateErasedCount =
    activeRequest.requestType === "ART_15_ACCESS"
      ? 0
      : activeRequest.requestType === "HYBRID_ACCESS_ERASURE"
        ? activeRequest.redactionSummary.erasableCount +
          activeRequest.redactionSummary.exportWithRedactionCount
        : activeRequest.redactionSummary.erasableCount;

  const isErasureOnly = activeRequest.requestType === "ART_17_ERASURE";

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5E4] pb-4">
        <div>
          <h1 className="text-[clamp(1.375rem,2vw,1.875rem)] font-semibold tracking-tight text-[#1E293B]">
            Art. 15 Packet, GDPR Letter &amp; Erasure Certificate
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Export zero-leak JSON subject packages, draft DPO response letters, and print A4 erasure audit certificates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="deliverables-case-select" className="sr-only">
            Select DSAR request
          </label>
            <select
              id="deliverables-case-select"
              value={activeRequest.id}
              onChange={(e) => setSelectedRequestId(e.target.value)}
              className="rounded border border-[#78716C] bg-white px-3 py-1.5 text-sm font-medium text-[#1E293B]"
            >
            {workspace.requests.map((r) => (
              <option key={r.id} value={r.id}>
                {r.referenceCode} — {r.subjectName}
              </option>
            ))}
          </select>
          <SlaBadge health={activeSla.health} label={activeSla.label} />
        </div>
      </div>

      {/* Top Row: Scrubbed Art. 15 Package + GDPR Response Letter */}
      <div className="no-print grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="min-w-0 lg:col-span-5 rounded-lg border border-[#E7E5E4] bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#1E293B]">
              Art. 15 Redacted Data Package (JSON)
            </h2>
            {isErasureOnly ? (
              <span className="inline-flex items-center rounded border border-[#E7E5E4] bg-[#F5F5F4] px-2 py-0.5 text-[11px] font-medium text-[#475569] whitespace-nowrap shrink-0">
                Art. 17 Erasure Only
              </span>
            ) : activeRequest.identityVerified &&
              activeRequest.redactionSummary.verifiedZeroLeaks ? (
              <span className="inline-flex items-center gap-1 rounded bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-medium text-[#15803D] whitespace-nowrap shrink-0">
                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Zero Leaks Confirmed</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-[#FEE2E2] px-2 py-0.5 text-[11px] font-medium text-[#991B1B] whitespace-nowrap shrink-0">
                <Lock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Gate Locked</span>
              </span>
            )}
          </div>

          {isErasureOnly ? (
            <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-4 text-xs text-[#475569] leading-relaxed">
              This request covers GDPR Art. 17 erasure only, so no Art. 15 access export bundle is generated. Use the GDPR response letter and A4 erasure certificate below.
            </div>
          ) : (
            <pre
              tabIndex={0}
              aria-label="Article 15 redacted JSON preview"
              className="max-h-80 overflow-auto rounded border border-[#78716C] bg-[#FAFAF9] p-3 font-mono text-[11px] leading-relaxed text-[#1E293B]"
            >
              {art15PackageJson}
            </pre>
          )}

          <button
            type="button"
            disabled={
              isErasureOnly ||
              !activeRequest.identityVerified ||
              !activeRequest.redactionSummary.verifiedZeroLeaks
            }
            onClick={handleDownloadArt15}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0F172A] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>
              {isErasureOnly
                ? "Art. 15 Packet Not Requested"
                : "Download Scrubbed Art. 15 JSON"}
            </span>
          </button>
        </section>

        <section className="min-w-0 lg:col-span-7 rounded-lg border border-[#E7E5E4] bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#1E293B]">
                GDPR Art. 12-17 Response Letter
              </h2>
              <p className="text-[11px] text-[#475569]">
                Engine: {activeRequest.aiEngine}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="letter-tone" className="sr-only">
                Letter tone
              </label>
              <select
                id="letter-tone"
                value={tone}
                onChange={(e) =>
                  setTone(e.target.value as "formal_eu" | "concise_plain")
                }
                className="rounded border border-[#78716C] bg-white px-2.5 py-1.5 text-xs text-[#1E293B]"
              >
                <option value="formal_eu">Formal EU DPO</option>
                <option value="concise_plain">Concise Plain</option>
              </select>

              <button
                type="button"
                disabled={isDrafting}
                onClick={handleDraftLetter}
                className="inline-flex items-center gap-1.5 rounded bg-[#1E293B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0F172A] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
              >
                {isDrafting ? (
                  <ActionLoader label="Drafting..." />
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>Draft GDPR Response</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <label htmlFor="gdpr-letter-editor" className="sr-only">
            GDPR Response Letter Body
          </label>
          <textarea
            id="gdpr-letter-editor"
            rows={13}
            value={displayLetter}
            onChange={(e) =>
              updateResponseLetterText(activeRequest.id, e.target.value)
            }
            className="w-full rounded border border-[#78716C] bg-[#FAFAF9] p-4 font-serif text-sm leading-relaxed text-[#1E293B]"
          />

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCopyLetter}
              className="inline-flex items-center gap-1.5 rounded border border-[#D6D3D1] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Copy Letter</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerBrowserDownload(
                  `${activeRequest.referenceCode.toLowerCase()}-response-letter.txt`,
                  displayLetter
                )
              }
              className="inline-flex items-center gap-1.5 rounded border border-[#D6D3D1] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Download .txt</span>
            </button>
          </div>
        </section>
      </div>

      {/* A4 Printable Art. 17 Erasure Audit Certificate */}
      <section className="print-certificate rounded-lg border border-[#D6D3D1] bg-white p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E7E5E4] pb-4">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#1E293B]">
              Certificate of GDPR DSAR Fulfillment &amp; Statutory Retention Audit
            </h2>
            <p className="mt-1 font-mono text-xs text-[#475569]">
              Ref: {activeRequest.referenceCode} · Controller: {workspace.policy.controllerName}
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCertificateMd}
              className="inline-flex items-center gap-1.5 rounded border border-[#D6D3D1] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Export .md</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded bg-[#1E293B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0F172A] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Print A4 Certificate</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
            <p className="text-[#475569]">Data Subject</p>
            <p className="mt-1 font-semibold text-[#1E293B]">
              {activeRequest.subjectName}
            </p>
            <p className="font-mono text-[11px] text-[#475569]">
              {activeRequest.subjectEmail}
            </p>
          </div>
          <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
            <p className="text-[#475569]">Statutory Deadline</p>
            <p className="mt-1 font-mono font-semibold text-[#1E293B] tabular-nums">
              {activeRequest.dueDate}
            </p>
            <p className="text-[11px] text-[#475569]">
              Intake {activeRequest.intakeDate}
            </p>
          </div>
          <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
            <p className="text-[#475569]">Disposition Counts</p>
            <p className="mt-1 font-mono font-semibold text-[#1E293B] tabular-nums">
              {certificateErasedCount} {activeRequest.dpoSignoff ? "purged" : "to purge"} ·{" "}
              {retainedRecords.length} retained
            </p>
            <p className="text-[11px] text-[#475569]">
              {activeRequest.redactionSummary.thirdPartyTokensScrubbed} 3rd-party PII scrubbed
            </p>
          </div>
          <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
            <p className="text-[#475569]">DPO Attestation</p>
            <p className="mt-1 font-semibold text-[#15803D] flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {activeRequest.dpoSignoff
                  ? activeRequest.dpoReviewer
                  : "Pending DPO Seal"}
              </span>
            </p>
            <p className="text-[11px] text-[#475569]">
              {STATUS_LABELS[activeRequest.status]}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="font-serif text-sm font-semibold text-[#1E293B]">
            Retained Records Under Statutory Exceptions (Art. 17(3)(b) &amp; Art. 17(3)(e))
          </h3>
          {retainedRecords.length === 0 ? (
            <p className="text-xs text-[#475569]">
              No statutory tax or legal defense holds apply to this request.
            </p>
          ) : (
            <div className="overflow-x-auto rounded border border-[#E7E5E4]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5F5F4] text-[#475569]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Record</th>
                    <th className="px-3 py-2 font-medium">Category</th>
                    <th className="px-3 py-2 font-medium">Legal Basis</th>
                    <th className="px-3 py-2 font-medium">Retained Until</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E5E4]">
                  {retainedRecords.map((rec) => (
                    <tr key={rec.id}>
                      <td className="px-3 py-2 font-mono text-[#1E293B]">
                        {rec.summary}
                      </td>
                      <td className="px-3 py-2 text-[#475569]">
                        {CATEGORY_LABELS[rec.category]}
                      </td>
                      <td className="px-3 py-2 font-medium text-[#15803D]">
                        {rec.legalBasis}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-[#1E293B]">
                        {rec.retentionUntil ?? "Until dispute close"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
