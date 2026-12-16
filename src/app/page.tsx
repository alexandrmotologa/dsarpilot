"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  FilePlus2,
  Lock,
  RotateCcw,
  Send,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { ActionLoader } from "@/components/shared/ActionLoader";
import { SlaBadge } from "@/components/shared/SlaBadge";
import { evaluateSla } from "@/lib/domain/sla";
import { useWorkspace } from "@/lib/storage/store";
import {
  REQUEST_TYPE_LABELS,
  STATUS_LABELS,
  VERIFICATION_LABELS,
  type VerificationMethod,
} from "@/lib/storage/types";

type QueueFilter = "ALL" | "ACTION_REQUIRED" | "IDENTITY_LOCKED" | "COMPLETED";

export default function CommandCenterPage() {
  const {
    workspace,
    isLoading,
    selectedRequestId,
    setSelectedRequestId,
    verifySubjectIdentity,
    extendRequestSla,
    dispatchOutboxNotification,
    resetWorkspace,
  } = useWorkspace();

  const [filter, setFilter] = useState<QueueFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [extensionReason, setExtensionReason] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const enrichedQueue = useMemo(() => {
    const priorityOrder = {
      OVERDUE: 0,
      CRITICAL: 1,
      DUE_SOON: 2,
      ON_TRACK: 3,
      COMPLETED: 4,
    };

    return workspace.requests
      .map((req) => ({
        request: req,
        sla: evaluateSla(req, workspace.policy, workspace.updatedAt),
      }))
      .sort((a, b) => {
        const pDiff = priorityOrder[a.sla.health] - priorityOrder[b.sla.health];
        if (pDiff !== 0) return pDiff;
        return a.sla.daysRemaining - b.sla.daysRemaining;
      });
  }, [workspace.policy, workspace.requests, workspace.updatedAt]);

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedQueue.filter(({ request }) => {
      if (filter === "ACTION_REQUIRED" && request.status === "COMPLETED") {
        return false;
      }
      if (filter === "IDENTITY_LOCKED" && request.identityVerified) {
        return false;
      }
      if (filter === "COMPLETED" && request.status !== "COMPLETED") {
        return false;
      }
      if (!q) return true;
      return (
        request.referenceCode.toLowerCase().includes(q) ||
        request.subjectName.toLowerCase().includes(q) ||
        request.subjectEmail.toLowerCase().includes(q)
      );
    });
  }, [enrichedQueue, filter, searchQuery]);

  const selectedItem =
    enrichedQueue.find((x) => x.request.id === selectedRequestId) ??
    enrichedQueue[0];

  // Aggregate Verdict Strip totals across active workspace
  const totals = useMemo(() => {
    return workspace.requests.reduce(
      (acc, r) => {
        acc.erasable += r.redactionSummary.erasableCount;
        acc.retained +=
          r.redactionSummary.taxRetentionCount +
          r.redactionSummary.legalHoldCount;
        acc.taxOnly += r.redactionSummary.taxRetentionCount;
        acc.legalOnly += r.redactionSummary.legalHoldCount;
        acc.scrubbedTokens += r.redactionSummary.thirdPartyTokensScrubbed;
        acc.redactedRecords += r.redactionSummary.exportWithRedactionCount;
        return acc;
      },
      {
        erasable: 0,
        retained: 0,
        taxOnly: 0,
        legalOnly: 0,
        scrubbedTokens: 0,
        redactedRecords: 0,
      }
    );
  }, [workspace.requests]);

  const verdictTotal = Math.max(
    1,
    totals.erasable + totals.retained + totals.redactedRecords
  );
  const erasablePct = Math.round((totals.erasable / verdictTotal) * 100);
  const retainedPct = Math.round((totals.retained / verdictTotal) * 100);
  const redactedPct = Math.max(0, 100 - erasablePct - retainedPct);

  const handleQuickVerify = async (
    requestId: string,
    method: VerificationMethod
  ) => {
    setBusyAction("verify");
    try {
      await verifySubjectIdentity(requestId, method);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExtend = async (requestId: string) => {
    setBusyAction("extend");
    try {
      const res = await extendRequestSla(requestId, extensionReason);
      if (res.ok) setExtensionReason("");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDigestDispatch = async () => {
    if (!selectedItem) return;
    setBusyAction("outbox");
    try {
      await dispatchOutboxNotification({
        requestId: selectedItem.request.id,
        channel: "SLACK_DPO",
        recipient: "#privacy-dpo",
        subject: `[SLA Digest] ${selectedItem.request.referenceCode} (${selectedItem.sla.label})`,
        bodyPreview: `${selectedItem.request.subjectName}: ${selectedItem.request.redactionSummary.erasableCount} erasable, ${selectedItem.request.redactionSummary.taxRetentionCount} tax holds, ${selectedItem.request.redactionSummary.thirdPartyTokensScrubbed} 3rd-party PII scrubbed.`,
        payloadJson: {
          referenceCode: selectedItem.request.referenceCode,
          slaHealth: selectedItem.sla.health,
          daysRemaining: selectedItem.sla.daysRemaining,
          identityVerified: selectedItem.request.identityVerified,
        },
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReset = async () => {
    setBusyAction("reset");
    try {
      await resetWorkspace();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5E4] pb-4">
        <div className="min-w-0">
          <h1 className="text-[clamp(1.375rem,2vw,1.875rem)] font-semibold tracking-tight text-[#1E293B]">
            30-Day GDPR DSAR Inbox
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            Art. 12(3) statutory deadline queue, tax retention exemptions, and third-party PII scrubbing status.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isLoading && <ActionLoader label="Syncing vault..." />}
          <button
            type="button"
            onClick={handleReset}
            disabled={busyAction === "reset"}
            className="inline-flex items-center gap-1.5 rounded border border-[#D6D3D1] bg-white px-3 py-2 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] active:scale-[0.98] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>{busyAction === "reset" ? "Resetting..." : "Reset Sandbox"}</span>
          </button>

          <Link
            href="/requests?intake=1"
            className="inline-flex items-center gap-1.5 rounded bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0F172A] active:scale-[0.98] whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>New DSAR Intake</span>
          </Link>
        </div>
      </div>

      {/* Live Comparison Strip: Erasure vs. Statutory Retention vs. Redacted PII */}
      <section
        aria-label="Erasure, statutory retention, and redaction verdict strip"
        className="rounded-lg border border-[#E7E5E4] bg-white p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-[#1E293B]">
            Erasure vs. Statutory Tax Retention vs. Redacted PII
          </h2>
          <span className="font-mono text-xs text-[#475569] tabular-nums">
            {workspace.requests.length} active cases · {workspace.policy.taxRetentionYears}y fiscal rule
          </span>
        </div>

        <div
          className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#F5F5F4]"
          role="img"
          aria-label={`Record split: ${erasablePct}% erasable, ${retainedPct}% statutory retention, ${redactedPct}% redacted export`}
        >
          <div
            style={{ width: `${erasablePct}%` }}
            className="bg-[#1E293B] transition-all"
          />
          <div
            style={{ width: `${retainedPct}%` }}
            className="bg-[#15803D] transition-all"
          />
          <div
            style={{ width: `${redactedPct}%` }}
            className="bg-[#991B1B] transition-all"
          />
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#475569]">
                Eligible for Erasure
              </span>
              <span className="font-mono text-lg font-semibold text-[#1E293B] tabular-nums">
                {totals.erasable}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#475569]">
              CRM, marketing, and telemetry records queued for Art. 17 purge.
            </p>
          </div>

          <div className="rounded border border-[#BBF7D0] bg-[#F0FDF4] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#15803D]">
                Statutory Retention Guard
              </span>
              <span className="font-mono text-lg font-semibold text-[#15803D] tabular-nums">
                {totals.retained}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#15803D]">
              {totals.taxOnly} tax invoices (Art. 17(3)(b)) · {totals.legalOnly} legal holds (Art. 17(3)(e)).
            </p>
          </div>

          <div className="rounded border border-[#FECACA] bg-[#FEF2F2] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#991B1B]">
                Third-Party PII Scrubbed
              </span>
              <span className="font-mono text-lg font-semibold text-[#991B1B] tabular-nums">
                {totals.scrubbedTokens}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#991B1B]">
              Foreign emails, phones, and names redacted across {totals.redactedRecords} Art. 15 packets.
            </p>
          </div>
        </div>
      </section>

      {/* Main Split: Inbox Queue (left) + Selected Case Dossier (right) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section
          aria-label="30-day DSAR SLA queue"
          className="min-w-0 lg:col-span-7 space-y-3"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["ALL", "All Requests"],
                  ["ACTION_REQUIRED", "Action Required"],
                  ["IDENTITY_LOCKED", "Gate Locked"],
                  ["COMPLETED", "Fulfilled"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filter === key
                      ? "border-[#1E293B] bg-[#1E293B] text-white"
                      : "border-[#D6D3D1] bg-white text-[#475569] hover:text-[#1E293B]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="w-full sm:w-56">
              <label
                htmlFor="inbox-search"
                className="block text-[11px] font-medium text-[#475569] mb-1"
              >
                Filter by reference or subject
              </label>
              <input
                id="inbox-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="DSAR-2026-041 or email"
                className="w-full rounded border border-[#78716C] bg-white px-2.5 py-1.5 text-xs text-[#1E293B] placeholder:text-[#64748B]"
              />
            </div>
          </div>

          <div className="divide-y divide-[#E7E5E4] rounded-lg border border-[#E7E5E4] bg-white">
            {filteredQueue.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#475569]">
                No DSAR requests match the active filter.
              </div>
            ) : (
              filteredQueue.map(({ request, sla }) => {
                const isSelected = selectedItem?.request.id === request.id;
                return (
                  <button
                    key={request.id}
                    type="button"
                    onClick={() => setSelectedRequestId(request.id)}
                    className={`w-full text-left p-4 transition-colors cursor-pointer block ${
                      isSelected
                        ? "bg-[#F5F5F4]"
                        : "bg-white hover:bg-[#FAFAF9]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-semibold text-[#1E293B] whitespace-nowrap shrink-0">
                          {request.referenceCode}
                        </span>
                        <span className="text-sm font-semibold text-[#1E293B] truncate">
                          {request.subjectName}
                        </span>
                        <span className="rounded border border-[#E7E5E4] bg-white px-2 py-0.5 text-[11px] font-medium text-[#475569] whitespace-nowrap shrink-0">
                          {REQUEST_TYPE_LABELS[request.requestType]}
                        </span>
                      </div>

                      <SlaBadge health={sla.health} label={sla.label} />
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                      <span className="truncate font-mono text-[11px]">
                        {request.subjectEmail}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                            request.identityVerified
                              ? "bg-[#DCFCE7] text-[#15803D]"
                              : "bg-[#FEE2E2] text-[#991B1B]"
                          }`}
                        >
                          {request.identityVerified ? (
                            <Unlock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          ) : (
                            <Lock className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                          )}
                          <span>
                            {request.identityVerified
                              ? "Identity Verified"
                              : "Identity Gate Locked"}
                          </span>
                        </span>

                        <span className="font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0">
                          {request.redactionSummary.totalRecords} rec ·{" "}
                          {request.redactionSummary.taxRetentionCount} tax ·{" "}
                          {request.redactionSummary.thirdPartyTokensScrubbed} scrubbed
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Selected Case Dossier */}
        <aside
          aria-label="Selected DSAR dossier"
          className="min-w-0 lg:col-span-5"
        >
          {selectedItem ? (
            <div className="rounded-lg border border-[#E7E5E4] bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E7E5E4] pb-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#475569]">
                      {selectedItem.request.referenceCode}
                    </span>
                    <SlaBadge
                      health={selectedItem.sla.health}
                      label={selectedItem.sla.label}
                    />
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-[#1E293B]">
                    {selectedItem.request.subjectName}
                  </h2>
                  <p className="font-mono text-xs text-[#475569] truncate">
                    {selectedItem.request.subjectEmail}
                  </p>
                </div>

                <span className="rounded border border-[#D6D3D1] bg-[#FAFAF9] px-2 py-1 text-[11px] font-medium text-[#1E293B] whitespace-nowrap shrink-0">
                  {STATUS_LABELS[selectedItem.request.status]}
                </span>
              </div>

              {/* SLA Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#475569] tabular-nums">
                  <span>Intake: {selectedItem.request.intakeDate}</span>
                  <span>Due: {selectedItem.request.dueDate}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#F5F5F4]">
                  <div
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (selectedItem.sla.elapsedDays /
                            selectedItem.sla.totalWindowDays) *
                            100
                        )
                      )}%`,
                    }}
                    className={`h-full ${
                      selectedItem.sla.health === "CRITICAL" ||
                      selectedItem.sla.health === "OVERDUE"
                        ? "bg-[#991B1B]"
                        : selectedItem.sla.health === "COMPLETED"
                          ? "bg-[#15803D]"
                          : "bg-[#1E293B]"
                    }`}
                  />
                </div>
              </div>

              {/* Verdict Breakdown */}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-2">
                  <p className="font-mono text-base font-semibold text-[#1E293B] tabular-nums">
                    {selectedItem.request.redactionSummary.erasableCount}
                  </p>
                  <p className="text-[11px] text-[#475569]">Erase</p>
                </div>
                <div className="rounded border border-[#BBF7D0] bg-[#F0FDF4] p-2">
                  <p className="font-mono text-base font-semibold text-[#15803D] tabular-nums">
                    {selectedItem.request.redactionSummary.taxRetentionCount +
                      selectedItem.request.redactionSummary.legalHoldCount}
                  </p>
                  <p className="text-[11px] text-[#15803D]">Retain</p>
                </div>
                <div className="rounded border border-[#FECACA] bg-[#FEF2F2] p-2">
                  <p className="font-mono text-base font-semibold text-[#991B1B] tabular-nums">
                    {selectedItem.request.redactionSummary.thirdPartyTokensScrubbed}
                  </p>
                  <p className="text-[11px] text-[#991B1B]">Scrubbed</p>
                </div>
              </div>

              {/* Identity Gate Control */}
              <div className="rounded border border-[#E7E5E4] bg-[#FAFAF9] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#1E293B]">
                    Identity Verification Gate
                  </span>
                  <span className="text-[11px] font-medium text-[#475569]">
                    {VERIFICATION_LABELS[selectedItem.request.verificationMethod]}
                  </span>
                </div>

                {!selectedItem.request.identityVerified ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction === "verify"}
                      onClick={() =>
                        handleQuickVerify(
                          selectedItem.request.id,
                          "signed_portal_session"
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded bg-[#1E293B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0F172A] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Verify via Portal Session</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === "verify"}
                      onClick={() =>
                        handleQuickVerify(
                          selectedItem.request.id,
                          "dkim_verified_email"
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded border border-[#D6D3D1] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <span>Verify via DKIM</span>
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[#15803D] flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Gate unlocked for Art. 15 export and Art. 17 execution.</span>
                  </p>
                )}
              </div>

              {/* Art. 12(3) Extension */}
              {selectedItem.sla.canExtend && (
                <div className="rounded border border-[#E7E5E4] bg-white p-3 space-y-2">
                  <label
                    htmlFor="art12-extension-reason"
                    className="block text-xs font-semibold text-[#1E293B]"
                  >
                    Art. 12(3) Complexity Extension (+60 days)
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="art12-extension-reason"
                      type="text"
                      value={extensionReason}
                      onChange={(e) => setExtensionReason(e.target.value)}
                      placeholder="Document complexity reason (min 20 chars)"
                      className="min-w-0 flex-1 rounded border border-[#78716C] bg-white px-2.5 py-1.5 text-xs text-[#1E293B] placeholder:text-[#64748B]"
                    />
                    <button
                      type="button"
                      disabled={busyAction === "extend"}
                      onClick={() => handleExtend(selectedItem.request.id)}
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-[#D6D3D1] bg-[#FAFAF9] px-3 py-1.5 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Extend +60d</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Deep Links to Workbench and Deliverables */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link
                  href="/requests"
                  className="inline-flex items-center justify-center rounded bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0F172A] whitespace-nowrap shrink-0"
                >
                  Open Redaction Workbench
                </Link>
                <Link
                  href="/deliverables"
                  className="inline-flex items-center justify-center rounded border border-[#D6D3D1] bg-white px-3.5 py-2 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] whitespace-nowrap shrink-0"
                >
                  View Packet &amp; Certificate
                </Link>
              </div>
            </div>
          ) : null}
        </aside>
      </div>

      {/* Autopilot vs Human Gate Matrix + Audit Trail & Outbox */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-lg border border-[#E7E5E4] bg-white p-4 lg:col-span-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#1E293B]">
            Deterministic Autopilot vs. Human DPO Gates
          </h2>
          <div className="divide-y divide-[#E7E5E4] text-xs">
            <div className="py-2 flex items-start justify-between gap-3">
              <span className="font-medium text-[#1E293B]">
                Cross-source identifier chaining &amp; discovery
              </span>
              <span className="rounded bg-[#F5F5F4] px-2 py-0.5 font-mono text-[11px] text-[#1E293B] whitespace-nowrap shrink-0">
                Autopilot
              </span>
            </div>
            <div className="py-2 flex items-start justify-between gap-3">
              <span className="font-medium text-[#1E293B]">
                Art. 17(3)(b) tax invoice retention guard
              </span>
              <span className="rounded bg-[#DCFCE7] px-2 py-0.5 font-mono text-[11px] text-[#15803D] whitespace-nowrap shrink-0">
                Autopilot
              </span>
            </div>
            <div className="py-2 flex items-start justify-between gap-3">
              <span className="font-medium text-[#1E293B]">
                Third-party PII scrubbing &amp; zero-leak check
              </span>
              <span className="rounded bg-[#FEE2E2] px-2 py-0.5 font-mono text-[11px] text-[#991B1B] whitespace-nowrap shrink-0">
                Autopilot
              </span>
            </div>
            <div className="py-2 flex items-start justify-between gap-3">
              <span className="font-medium text-[#1E293B]">
                Subject identity verification unlock
              </span>
              <span className="rounded border border-[#D6D3D1] bg-white px-2 py-0.5 font-mono text-[11px] text-[#1E293B] whitespace-nowrap shrink-0">
                Human Gate
              </span>
            </div>
            <div className="py-2 flex items-start justify-between gap-3">
              <span className="font-medium text-[#1E293B]">
                DPO sign-off, Art. 17 purge &amp; final notice
              </span>
              <span className="rounded border border-[#D6D3D1] bg-white px-2 py-0.5 font-mono text-[11px] text-[#1E293B] whitespace-nowrap shrink-0">
                Human Gate
              </span>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-[#E7E5E4] bg-white p-4 lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#1E293B]">
              Compliance Audit Trail &amp; #privacy-dpo Outbox
            </h2>
            <button
              type="button"
              disabled={!selectedItem || busyAction === "outbox"}
              onClick={handleDigestDispatch}
              className="inline-flex items-center gap-1.5 rounded border border-[#D6D3D1] bg-[#FAFAF9] px-2.5 py-1 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {busyAction === "outbox"
                  ? "Dispatching..."
                  : "Send #privacy-dpo Alert"}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
                Recent Audit Events
              </p>
              <div className="divide-y divide-[#E7E5E4] rounded border border-[#E7E5E4] bg-[#FAFAF9]">
                {workspace.auditLog.slice(0, 4).map((entry) => (
                  <div key={entry.id} className="p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1E293B]">
                        {entry.actorName}
                      </span>
                      <span className="font-mono text-[11px] text-[#475569] tabular-nums">
                        {entry.timestamp.slice(0, 10)}
                      </span>
                    </div>
                    <p className="mt-1 text-[#475569] leading-snug">
                      {entry.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
                Outbox Dispatches
              </p>
              <div className="divide-y divide-[#E7E5E4] rounded border border-[#E7E5E4] bg-[#FAFAF9]">
                {workspace.outbox.slice(0, 4).map((msg) => (
                  <div key={msg.id} className="p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[#1E293B]">
                        {msg.recipient}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium whitespace-nowrap shrink-0 ${
                          msg.deliveryStatus === "DISPATCHED"
                            ? "bg-[#DCFCE7] text-[#15803D]"
                            : msg.deliveryStatus === "FAILED"
                              ? "bg-[#FEE2E2] text-[#991B1B]"
                              : "bg-[#F5F5F4] text-[#475569]"
                        }`}
                      >
                        {msg.deliveryStatus}
                      </span>
                    </div>
                    <p className="mt-1 font-medium text-[#1E293B] truncate">
                      {msg.subject}
                    </p>
                    <p className="mt-0.5 text-[#475569] line-clamp-2">
                      {msg.bodyPreview}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
