"use client";

import { useState } from "react";
import { Download, Save } from "lucide-react";
import { evaluateSla } from "@/lib/domain/sla";
import { useWorkspace } from "@/lib/storage/store";
import {
  REQUEST_TYPE_LABELS,
  STATUS_LABELS,
  type RetentionPolicyConfig,
} from "@/lib/storage/types";
import { triggerBrowserDownload } from "@/lib/utils/download";
import { escapeCsvCell } from "@/lib/utils/constants";

function RetentionPolicyForm({
  initialPolicy,
  onSavePolicy,
  onValidationError,
}: {
  initialPolicy: RetentionPolicyConfig;
  onSavePolicy: (next: RetentionPolicyConfig) => Promise<void>;
  onValidationError: (msg: string) => void;
}) {
  const [form, setForm] = useState<RetentionPolicyConfig>(initialPolicy);
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.criticalThresholdDays >= form.dueSoonThresholdDays) {
      onValidationError(
        "Critical SLA threshold must be strictly less than the Due Soon threshold."
      );
      return;
    }
    setIsSaving(true);
    try {
      await onSavePolicy(form);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="rounded-lg border border-[#E7E5E4] bg-white p-5 space-y-5"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1">
          <label
            htmlFor="tax-retention-years"
            className="block text-xs font-medium text-[#1E293B]"
          >
            Statutory Tax Invoice Retention (Art. 17(3)(b))
          </label>
          <select
            id="tax-retention-years"
            value={form.taxRetentionYears}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                taxRetentionYears: Number(e.target.value) === 5 ? 5 : 7,
              }))
            }
            className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
          >
            <option value={7}>7 Years (Strict EU / Fiscal Audit)</option>
            <option value={5}>5 Years (Standard Accounting Window)</option>
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="payroll-retention-years"
            className="block text-xs font-medium text-[#1E293B]"
          >
            Statutory Payroll Retention
          </label>
          <select
            id="payroll-retention-years"
            value={form.payrollRetentionYears}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                payrollRetentionYears: Number(e.target.value) === 7 ? 7 : 5,
              }))
            }
            className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
          >
            <option value={5}>5 Years</option>
            <option value={7}>7 Years</option>
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="redaction-prefix"
            className="block text-xs font-medium text-[#1E293B]"
          >
            Redaction Token Prefix
          </label>
          <input
            id="redaction-prefix"
            type="text"
            minLength={3}
            maxLength={40}
            required
            value={form.redactionPrefix}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, redactionPrefix: e.target.value }))
            }
            className="w-full rounded border border-[#78716C] bg-white px-3 py-2 font-mono text-sm text-[#1E293B]"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="due-soon-days"
            className="block text-xs font-medium text-[#1E293B]"
          >
            Due Soon Threshold (Days Remaining)
          </label>
          <input
            id="due-soon-days"
            type="number"
            min={1}
            max={25}
            value={form.dueSoonThresholdDays}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                dueSoonThresholdDays: Number(e.target.value) || 10,
              }))
            }
            className="w-full rounded border border-[#78716C] bg-white px-3 py-2 font-mono text-sm text-[#1E293B] tabular-nums"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="critical-days"
            className="block text-xs font-medium text-[#1E293B]"
          >
            Critical SLA Threshold (Days Remaining)
          </label>
          <input
            id="critical-days"
            type="number"
            min={0}
            max={10}
            value={form.criticalThresholdDays}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                criticalThresholdDays: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="w-full rounded border border-[#78716C] bg-white px-3 py-2 font-mono text-sm text-[#1E293B] tabular-nums"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="default-dpo-reviewer"
            className="block text-xs font-medium text-[#1E293B]"
          >
            Default DPO Signatory
          </label>
          <input
            id="default-dpo-reviewer"
            type="text"
            minLength={2}
            maxLength={120}
            required
            value={form.dpoDefaultReviewer}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                dpoDefaultReviewer: e.target.value,
              }))
            }
            className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="controller-name"
            className="block text-xs font-medium text-[#1E293B]"
          >
            Data Controller Legal Name
          </label>
          <input
            id="controller-name"
            type="text"
            minLength={2}
            maxLength={140}
            required
            value={form.controllerName}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, controllerName: e.target.value }))
            }
            className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="controller-email"
            className="block text-xs font-medium text-[#1E293B]"
          >
            Controller Privacy Contact Email
          </label>
          <input
            id="controller-email"
            type="email"
            required
            value={form.controllerEmail}
            onChange={(e) =>
              setForm((prev) => ({ ...prev, controllerEmail: e.target.value }))
            }
            className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-6 border-t border-[#E7E5E4] pt-4 text-xs">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={form.scrubThirdPartyNames}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                scrubThirdPartyNames: e.target.checked,
              }))
            }
            className="h-4 w-4 rounded border-[#78716C]"
          />
          <span className="font-medium text-[#1E293B]">
            Scrub tagged non-subject staff and third-party names
          </span>
        </label>

        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={form.scrubThirdPartyIbans}
            onChange={(e) =>
              setForm((prev) => ({
                ...prev,
                scrubThirdPartyIbans: e.target.checked,
              }))
            }
            className="h-4 w-4 rounded border-[#78716C]"
          />
          <span className="font-medium text-[#1E293B]">
            Scrub third-party IBANs while keeping subject IBAN intact
          </span>
        </label>
      </div>

      <div className="flex items-center justify-end">
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center gap-1.5 rounded bg-[#1E293B] px-4 py-2 text-xs font-medium text-white hover:bg-[#0F172A] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Save className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>
            {isSaving
              ? "Re-evaluating..."
              : "Save Policy & Re-evaluate Open Requests"}
          </span>
        </button>
      </div>
    </form>
  );
}

export default function RetentionRulesPage() {
  const { workspace, updatePolicyConfig, pushToast } = useWorkspace();

  const handleExportRegisterCsv = () => {
    const headers = [
      "Reference Code",
      "Request Type",
      "Data Subject",
      "Subject Email",
      "Intake Date",
      "Statutory Due Date",
      "Extended Days",
      "Identity Verified",
      "Status",
      "Total Records",
      "Erasable Count",
      "Statutory Tax Holds",
      "Legal Holds",
      "Third-Party Tokens Scrubbed",
      "DPO Signoff",
    ];

    const rows = workspace.requests.map((r) => [
      r.referenceCode,
      REQUEST_TYPE_LABELS[r.requestType],
      r.subjectName,
      r.subjectEmail,
      r.intakeDate,
      r.dueDate,
      r.extendedDays,
      r.identityVerified ? "Yes" : "No",
      STATUS_LABELS[r.status],
      r.redactionSummary.totalRecords,
      r.redactionSummary.erasableCount,
      r.redactionSummary.taxRetentionCount,
      r.redactionSummary.legalHoldCount,
      r.redactionSummary.thirdPartyTokensScrubbed,
      r.dpoSignoff ? r.dpoReviewer : "Pending",
    ]);

    const csv = [headers, ...rows]
      .map((line) => line.map(escapeCsvCell).join(","))
      .join("\r\n");

    triggerBrowserDownload(
      `dsarpilot-compliance-register-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      "text/csv;charset=utf-8"
    );
    pushToast(
      "success",
      "Exported RFC-4180 compliance register CSV with formula-injection protection."
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5E4] pb-4">
        <div>
          <h1 className="text-[clamp(1.375rem,2vw,1.875rem)] font-semibold tracking-tight text-[#1E293B]">
            Statutory Retention Rules &amp; Compliance Register
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Configure accounting retention schedules, SLA alert thresholds, and third-party PII redaction rules.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportRegisterCsv}
          className="inline-flex items-center gap-1.5 rounded bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0F172A] cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Export DPO Register (CSV)</span>
        </button>
      </div>

      <RetentionPolicyForm
        key={workspace.updatedAt}
        initialPolicy={workspace.policy}
        onSavePolicy={updatePolicyConfig}
        onValidationError={(msg) => pushToast("error", msg)}
      />

      {/* DPO Compliance Register Table */}
      <section className="rounded-lg border border-[#E7E5E4] bg-white p-4 space-y-3">
        <h2 className="text-sm font-semibold text-[#1E293B]">
          DPO Statutory Compliance Register
        </h2>

        <div className="overflow-x-auto rounded border border-[#E7E5E4]">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F5F5F4] text-[#475569]">
              <tr>
                <th className="px-3 py-2 font-medium">Reference</th>
                <th className="px-3 py-2 font-medium">Data Subject</th>
                <th className="px-3 py-2 font-medium">Scope</th>
                <th className="px-3 py-2 font-medium">SLA Status</th>
                <th className="px-3 py-2 font-medium">Erase</th>
                <th className="px-3 py-2 font-medium">Retain</th>
                <th className="px-3 py-2 font-medium">3rd-Party Scrubbed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4] tabular-nums">
              {workspace.requests.map((r) => {
                const sla = evaluateSla(r, workspace.policy, workspace.updatedAt);
                return (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono font-semibold text-[#1E293B]">
                      {r.referenceCode}
                    </td>
                    <td className="px-3 py-2 text-[#1E293B]">
                      {r.subjectName}
                    </td>
                    <td className="px-3 py-2 text-[#475569]">
                      {REQUEST_TYPE_LABELS[r.requestType]}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#1E293B]">
                      {sla.label}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#1E293B]">
                      {r.redactionSummary.erasableCount}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#15803D]">
                      {r.redactionSummary.taxRetentionCount +
                        r.redactionSummary.legalHoldCount}
                    </td>
                    <td className="px-3 py-2 font-mono text-[#991B1B]">
                      {r.redactionSummary.thirdPartyTokensScrubbed}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
