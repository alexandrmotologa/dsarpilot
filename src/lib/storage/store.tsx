"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { buildDeterministicGdprLetter } from "@/lib/ai/fallback";
import { createSeedWorkspace } from "@/lib/data/seed";
import { discoverSubjectRecords } from "@/lib/domain/discovery";
import { calculateDueDate, validateArt12Extension } from "@/lib/domain/sla";
import {
  getOrCreateWorkspaceId,
  readByokConfig,
  readLocalWorkspace,
  writeByokConfig,
  writeLocalWorkspace,
  type ByokConfig,
} from "@/lib/storage/local-store";
import type {
  AuditLogEntry,
  DsarRequest,
  DsarRequestType,
  DsarWorkspaceState,
  OutboxMessage,
  RetentionPolicyConfig,
  SystemDumpSource,
  VerificationMethod,
} from "@/lib/storage/types";

export interface ToastNotice {
  id: string;
  tone: "success" | "error" | "info";
  message: string;
}

export interface CreateRequestInput {
  requestType: DsarRequestType;
  subjectName: string;
  subjectEmail: string;
  subjectPhone: string;
  subjectIban: string;
  customerId: string;
  intakeDate: string;
  identityVerified: boolean;
  verificationMethod: VerificationMethod;
  sources: SystemDumpSource[];
}

interface WorkspaceContextValue {
  workspace: DsarWorkspaceState;
  storageMode: "supabase" | "local-fallback";
  isLoading: boolean;
  isSaving: boolean;
  selectedRequestId: string;
  setSelectedRequestId: (id: string) => void;
  byokConfig: ByokConfig;
  updateByokConfig: (cfg: ByokConfig) => void;
  toasts: ToastNotice[];
  dismissToast: (id: string) => void;
  pushToast: (tone: ToastNotice["tone"], message: string) => void;
  createDsarRequest: (input: CreateRequestInput) => Promise<DsarRequest>;
  appendSourceToRequest: (
    requestId: string,
    source: SystemDumpSource
  ) => Promise<void>;
  verifySubjectIdentity: (
    requestId: string,
    method: VerificationMethod
  ) => Promise<void>;
  extendRequestSla: (
    requestId: string,
    justification: string
  ) => Promise<{ ok: boolean; error?: string }>;
  approveDpoSignoff: (
    requestId: string,
    reviewer: string,
    notes: string
  ) => Promise<{ ok: boolean; error?: string }>;
  draftGdprLetter: (
    requestId: string,
    tone?: "formal_eu" | "concise_plain"
  ) => Promise<{ engine: string; notice?: string }>;
  updateResponseLetterText: (requestId: string, letter: string) => Promise<void>;
  updatePolicyConfig: (nextPolicy: RetentionPolicyConfig) => Promise<void>;
  dispatchOutboxNotification: (params: {
    requestId: string;
    channel: OutboxMessage["channel"];
    recipient: string;
    subject: string;
    bodyPreview: string;
    payloadJson: Record<string, unknown>;
  }) => Promise<void>;
  resetWorkspace: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function makeUniqueId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function nextReferenceCode(requests: DsarRequest[]): string {
  const year = new Date().getUTCFullYear();
  let maxNum = 42;
  for (const req of requests) {
    const m = req.referenceCode.match(/-(\d+)$/);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `DSAR-${year}-${String(maxNum + 1).padStart(3, "0")}`;
}

const SSR_SEED_ANCHOR = "2026-12-16T12:00:00.000Z";

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [workspace, setWorkspace] = useState<DsarWorkspaceState>(() =>
    createSeedWorkspace("default-cleanroom", SSR_SEED_ANCHOR)
  );
  const [storageMode, setStorageMode] = useState<"supabase" | "local-fallback">(
    "local-fallback"
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [selectedRequestId, setSelectedRequestId] =
    useState<string>("req_elena_041");
  const [byokConfig, setByokConfig] = useState<ByokConfig>({
    provider: "gemini",
    apiKey: "",
    webhookUrl: "",
  });
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (tone: ToastNotice["tone"], message: string) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const wsId = getOrCreateWorkspaceId();
      const loadedByok = readByokConfig();
      const localCached = readLocalWorkspace(wsId);

      try {
        const res = await fetch(
          `/api/workspace?workspaceId=${encodeURIComponent(wsId)}`,
          { cache: "no-store" }
        );
        if (!res.ok) throw new Error("Failed to load workspace");
        const data = (await res.json()) as {
          storageMode: "supabase" | "local-fallback";
          workspace: DsarWorkspaceState;
        };
        if (cancelled) return;
        setByokConfig(loadedByok);
        setStorageMode(data.storageMode);

        // If server is local-fallback and we already had local changes, keep localCached
        const chosen =
          data.storageMode === "local-fallback" && localCached
            ? localCached
            : data.workspace;
        setWorkspace(chosen);
        writeLocalWorkspace(chosen);
        if (chosen.requests.length > 0) {
          setSelectedRequestId((curr) =>
            chosen.requests.some((r) => r.id === curr)
              ? curr
              : chosen.requests[0].id
          );
        }
      } catch {
        if (!cancelled) {
          setByokConfig(loadedByok);
          if (localCached) {
            setWorkspace(localCached);
            if (localCached.requests.length > 0) {
              setSelectedRequestId(localCached.requests[0].id);
            }
          }
          setStorageMode("local-fallback");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const persistWorkspace = useCallback(
    async (next: DsarWorkspaceState) => {
      const stamped: DsarWorkspaceState = {
        ...next,
        updatedAt: new Date().toISOString(),
      };
      setWorkspace(stamped);
      writeLocalWorkspace(stamped);
      setIsSaving(true);
      try {
        const res = await fetch("/api/workspace", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(stamped),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            storageMode: "supabase" | "local-fallback";
          };
          setStorageMode(data.storageMode);
        }
      } catch {
        // Local fallback already persisted
      } finally {
        setIsSaving(false);
      }
    },
    []
  );

  const updateByokConfig = useCallback(
    (cfg: ByokConfig) => {
      setByokConfig(cfg);
      writeByokConfig(cfg);
      pushToast("success", "Workspace AI and webhook preferences saved locally.");
    },
    [pushToast]
  );

  const createDsarRequest = useCallback(
    async (input: CreateRequestInput): Promise<DsarRequest> => {
      const nowIso = new Date().toISOString();
      const id = makeUniqueId("req");
      const referenceCode = nextReferenceCode(workspace.requests);
      const dueDate = calculateDueDate(
        input.intakeDate,
        workspace.policy.defaultSlaDays,
        0
      );

      const discovery = discoverSubjectRecords(
        {
          name: input.subjectName,
          email: input.subjectEmail,
          phone: input.subjectPhone,
          iban: input.subjectIban,
          customerId: input.customerId,
        },
        input.sources,
        input.requestType,
        workspace.policy
      );

      const status = !input.identityVerified
        ? "IDENTITY_PENDING"
        : discovery.records.length > 0
          ? "DPO_REVIEW"
          : "DISCOVERY_COMPLETE";

      const newReq: DsarRequest = {
        id,
        referenceCode,
        requestType: input.requestType,
        subjectName: input.subjectName.trim(),
        subjectEmail: input.subjectEmail.trim(),
        subjectPhone: input.subjectPhone.trim(),
        subjectIban: input.subjectIban.trim(),
        customerId:
          input.customerId.trim() || discovery.discoveredCustomerIds[0] || "",
        identityVerified: input.identityVerified,
        verificationMethod: input.identityVerified
          ? input.verificationMethod
          : "pending",
        intakeDate: input.intakeDate,
        dueDate,
        extendedDays: 0,
        extensionJustification: "",
        status,
        dpoSignoff: false,
        dpoReviewer: "",
        dpoNotes: "",
        sources: input.sources,
        records: discovery.records,
        redactionSummary: discovery.summary,
        responseLetter: "",
        aiEngine: "deterministic-fallback",
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const auditEntry: AuditLogEntry = {
        id: makeUniqueId("aud"),
        timestamp: nowIso,
        requestId: id,
        actor: "SYSTEM",
        actorName: "Discovery Engine",
        action: "DSAR_INGESTED",
        summary: `Ingested ${referenceCode} (${input.subjectName}): ${discovery.summary.totalRecords} records matched, ${discovery.summary.taxRetentionCount} tax holds, ${discovery.summary.thirdPartyTokensScrubbed} foreign tokens scrubbed.`,
        minutesSaved: 45,
      };

      const next: DsarWorkspaceState = {
        ...workspace,
        requests: [newReq, ...workspace.requests],
        auditLog: [auditEntry, ...workspace.auditLog],
      };

      await persistWorkspace(next);
      setSelectedRequestId(id);
      pushToast(
        "success",
        `${referenceCode} logged: ${discovery.summary.totalRecords} records discovered and scrubbed.`
      );
      return newReq;
    },
    [persistWorkspace, pushToast, workspace]
  );

  const appendSourceToRequest = useCallback(
    async (requestId: string, source: SystemDumpSource) => {
      const target = workspace.requests.find((r) => r.id === requestId);
      if (!target) return;
      if (target.status === "COMPLETED") {
        pushToast(
          "error",
          "Cannot attach additional exports to a sealed and completed request."
        );
        return;
      }

      const nowIso = new Date().toISOString();
      const nextSources = [...target.sources, source];
      const discovery = discoverSubjectRecords(
        {
          name: target.subjectName,
          email: target.subjectEmail,
          phone: target.subjectPhone,
          iban: target.subjectIban,
          customerId: target.customerId,
        },
        nextSources,
        target.requestType,
        workspace.policy
      );

      const updatedReqs = workspace.requests.map((r) =>
        r.id === requestId
          ? {
              ...r,
              customerId: r.customerId || discovery.discoveredCustomerIds[0] || "",
              sources: nextSources,
              records: discovery.records,
              redactionSummary: discovery.summary,
              updatedAt: nowIso,
            }
          : r
      );

      const auditEntry: AuditLogEntry = {
        id: makeUniqueId("aud"),
        timestamp: nowIso,
        requestId,
        actor: "ANALYST",
        actorName: "Privacy Operations",
        action: "SOURCE_EXPORT_APPENDED",
        summary: `Attached ${source.name} (${source.systemType}) to ${target.referenceCode}; total matched records: ${discovery.summary.totalRecords}.`,
        minutesSaved: 15,
      };

      await persistWorkspace({
        ...workspace,
        requests: updatedReqs,
        auditLog: [auditEntry, ...workspace.auditLog],
      });
      pushToast(
        "success",
        `Attached ${source.name}: ${discovery.summary.totalRecords} total records matched.`
      );
    },
    [persistWorkspace, pushToast, workspace]
  );

  const verifySubjectIdentity = useCallback(
    async (requestId: string, method: VerificationMethod) => {
      const nowIso = new Date().toISOString();
      const target = workspace.requests.find((r) => r.id === requestId);
      if (!target) return;

      const updatedReqs = workspace.requests.map((r) => {
        if (r.id !== requestId) return r;
        const verified = method !== "pending";
        return {
          ...r,
          identityVerified: verified,
          verificationMethod: method,
          status:
            r.status === "COMPLETED"
              ? ("COMPLETED" as const)
              : verified
                ? ("DPO_REVIEW" as const)
                : ("IDENTITY_PENDING" as const),
          updatedAt: nowIso,
        };
      });

      const auditEntry: AuditLogEntry = {
        id: makeUniqueId("aud"),
        timestamp: nowIso,
        requestId,
        actor: "ANALYST",
        actorName: "Privacy Operations",
        action:
          method !== "pending" ? "IDENTITY_VERIFIED" : "IDENTITY_REVOKED",
        summary:
          method !== "pending"
            ? `Verified data subject identity for ${target.referenceCode} via ${method.replace(/_/g, " ")}.`
            : `Revoked identity verification for ${target.referenceCode}; fulfillment gates re-locked.`,
        minutesSaved: 10,
      };

      await persistWorkspace({
        ...workspace,
        requests: updatedReqs,
        auditLog: [auditEntry, ...workspace.auditLog],
      });
      pushToast(
        "success",
        method !== "pending"
          ? `Identity gate unlocked for ${target.referenceCode}.`
          : `Identity gate locked for ${target.referenceCode}.`
      );
    },
    [persistWorkspace, pushToast, workspace]
  );

  const extendRequestSla = useCallback(
    async (
      requestId: string,
      justification: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const check = validateArt12Extension(60, justification);
      if (!check.valid) {
        pushToast("error", check.error ?? "Invalid extension justification.");
        return { ok: false, error: check.error };
      }

      const target = workspace.requests.find((r) => r.id === requestId);
      if (!target) return { ok: false, error: "Request not found." };
      if (target.extendedDays > 0) {
        return {
          ok: false,
          error: "Art. 12(3) 60-day extension has already been applied.",
        };
      }

      const nowIso = new Date().toISOString();
      const newDue = calculateDueDate(
        target.intakeDate,
        workspace.policy.defaultSlaDays,
        60
      );

      const updatedReqs = workspace.requests.map((r) =>
        r.id === requestId
          ? {
              ...r,
              extendedDays: 60,
              dueDate: newDue,
              extensionJustification: justification.trim(),
              updatedAt: nowIso,
            }
          : r
      );

      const auditEntry: AuditLogEntry = {
        id: makeUniqueId("aud"),
        timestamp: nowIso,
        requestId,
        actor: "DPO",
        actorName: workspace.policy.dpoDefaultReviewer,
        action: "ART_12_3_EXTENSION",
        summary: `Applied +60d GDPR Art. 12(3) deadline extension on ${target.referenceCode} (new due date ${newDue}).`,
        minutesSaved: 15,
      };

      await persistWorkspace({
        ...workspace,
        requests: updatedReqs,
        auditLog: [auditEntry, ...workspace.auditLog],
      });
      pushToast(
        "success",
        `Extended ${target.referenceCode} deadline to ${newDue} (+60 days).`
      );
      return { ok: true };
    },
    [persistWorkspace, pushToast, workspace]
  );

  const approveDpoSignoff = useCallback(
    async (
      requestId: string,
      reviewer: string,
      notes: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const target = workspace.requests.find((r) => r.id === requestId);
      if (!target) return { ok: false, error: "Request not found." };
      if (!target.identityVerified) {
        const msg =
          "Identity Verification Gate is locked. Verify subject identity before DPO sign-off.";
        pushToast("error", msg);
        return { ok: false, error: msg };
      }
      if (!target.redactionSummary.verifiedZeroLeaks) {
        const msg =
          "Zero-leak PII check failed. Resolve remaining third-party identifiers before sign-off.";
        pushToast("error", msg);
        return { ok: false, error: msg };
      }

      const nowIso = new Date().toISOString();
      const finalReviewer =
        reviewer.trim() || workspace.policy.dpoDefaultReviewer;

      const updatedReqs = workspace.requests.map((r) => {
        if (r.id !== requestId) return r;
        const purgedRecords = r.records.map((rec) => {
          const shouldPurge =
            r.requestType !== "ART_15_ACCESS" &&
            (rec.retentionVerdict === "ELIGIBLE_FOR_ERASURE" ||
              (r.requestType === "HYBRID_ACCESS_ERASURE" &&
                rec.retentionVerdict === "EXPORT_WITH_REDACTION"));
          return shouldPurge ? { ...rec, purged: true } : rec;
        });
        const letter =
          r.responseLetter.trim().length > 0
            ? r.responseLetter
            : buildDeterministicGdprLetter({
                request: { ...r, dpoReviewer: finalReviewer },
                policy: workspace.policy,
              });
        return {
          ...r,
          dpoSignoff: true,
          dpoReviewer: finalReviewer,
          dpoNotes: notes.trim() || r.dpoNotes,
          status: "COMPLETED" as const,
          records: purgedRecords,
          responseLetter: letter,
          updatedAt: nowIso,
        };
      });

      const purgedCount =
        target.requestType === "HYBRID_ACCESS_ERASURE"
          ? target.redactionSummary.erasableCount +
            target.redactionSummary.exportWithRedactionCount
          : target.requestType === "ART_15_ACCESS"
            ? 0
            : target.redactionSummary.erasableCount;

      const auditEntry: AuditLogEntry = {
        id: makeUniqueId("aud"),
        timestamp: nowIso,
        requestId,
        actor: "DPO",
        actorName: finalReviewer,
        action: "DPO_SIGNOFF_SEALED",
        summary: `DPO approved ${target.referenceCode}: purged ${purgedCount} non-exempt records, protected ${target.redactionSummary.taxRetentionCount + target.redactionSummary.legalHoldCount} retained records.`,
        minutesSaved: 60,
      };

      const outboxEntry: OutboxMessage = {
        id: makeUniqueId("out"),
        timestamp: nowIso,
        channel: "SUBJECT_EMAIL",
        recipient: target.subjectEmail,
        subject: `GDPR Fulfillment Notice (${target.referenceCode})`,
        bodyPreview: `Fulfilled ${target.referenceCode} for ${target.subjectName}. Zero third-party leaks verified.`,
        payloadJson: {
          referenceCode: target.referenceCode,
          reviewer: finalReviewer,
          erasablePurged: purgedCount,
          retainedCount:
            target.redactionSummary.taxRetentionCount +
            target.redactionSummary.legalHoldCount,
        },
        deliveryStatus: "DISPATCHED",
        requestId,
      };

      await persistWorkspace({
        ...workspace,
        requests: updatedReqs,
        auditLog: [auditEntry, ...workspace.auditLog],
        outbox: [outboxEntry, ...workspace.outbox],
      });
      pushToast(
        "success",
        `${target.referenceCode} sealed by DPO and erasure batch executed.`
      );
      return { ok: true };
    },
    [persistWorkspace, pushToast, workspace]
  );

  const draftGdprLetter = useCallback(
    async (
      requestId: string,
      tone: "formal_eu" | "concise_plain" = "formal_eu"
    ): Promise<{ engine: string; notice?: string }> => {
      const target = workspace.requests.find((r) => r.id === requestId);
      if (!target) {
        return { engine: "deterministic-fallback", notice: "Request not found" };
      }

      try {
        const res = await fetch("/api/ai/draft-response", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tone,
            byokProvider: byokConfig.apiKey ? byokConfig.provider : undefined,
            byokApiKey: byokConfig.apiKey || undefined,
            policy: {
              controllerName: workspace.policy.controllerName,
              controllerEmail: workspace.policy.controllerEmail,
              dpoDefaultReviewer: workspace.policy.dpoDefaultReviewer,
              taxRetentionYears: workspace.policy.taxRetentionYears,
            },
            request: {
              referenceCode: target.referenceCode,
              requestType: target.requestType,
              subjectName: target.subjectName,
              subjectEmail: target.subjectEmail,
              intakeDate: target.intakeDate,
              dueDate: target.dueDate,
              extendedDays: target.extendedDays,
              extensionJustification: target.extensionJustification,
              identityVerified: target.identityVerified,
              dpoReviewer: target.dpoReviewer,
              records: target.records.map((rec) => ({
                id: rec.id,
                summary: rec.summary,
                retentionVerdict: rec.retentionVerdict,
                retentionUntil: rec.retentionUntil,
              })),
              redactionSummary: target.redactionSummary,
            },
          }),
        });

        const data = (await res.json()) as {
          letter: string;
          engine: string;
          notice?: string;
        };
        const nowIso = new Date().toISOString();
        const updatedReqs = workspace.requests.map((r) =>
          r.id === requestId
            ? {
                ...r,
                responseLetter: data.letter,
                aiEngine: data.engine,
                updatedAt: nowIso,
              }
            : r
        );
        await persistWorkspace({ ...workspace, requests: updatedReqs });
        pushToast(
          "info",
          `GDPR response letter drafted via ${data.engine}.`
        );
        return { engine: data.engine, notice: data.notice };
      } catch {
        const fallbackLetter = buildDeterministicGdprLetter({
          request: target,
          policy: workspace.policy,
          tone,
        });
        const nowIso = new Date().toISOString();
        const updatedReqs = workspace.requests.map((r) =>
          r.id === requestId
            ? {
                ...r,
                responseLetter: fallbackLetter,
                aiEngine: "deterministic-fallback",
                updatedAt: nowIso,
              }
            : r
        );
        await persistWorkspace({ ...workspace, requests: updatedReqs });
        pushToast("info", "Drafted using deterministic GDPR template.");
        return { engine: "deterministic-fallback" };
      }
    },
    [byokConfig, persistWorkspace, pushToast, workspace]
  );

  const updateResponseLetterText = useCallback(
    async (requestId: string, letter: string) => {
      const nowIso = new Date().toISOString();
      const updatedReqs = workspace.requests.map((r) =>
        r.id === requestId ? { ...r, responseLetter: letter, updatedAt: nowIso } : r
      );
      await persistWorkspace({ ...workspace, requests: updatedReqs });
    },
    [persistWorkspace, workspace]
  );

  const updatePolicyConfig = useCallback(
    async (nextPolicy: RetentionPolicyConfig) => {
      const nowIso = new Date().toISOString();
      const updatedReqs = workspace.requests.map((req) => {
        if (req.status === "COMPLETED") return req;
        const reEvaluated = discoverSubjectRecords(
          {
            name: req.subjectName,
            email: req.subjectEmail,
            phone: req.subjectPhone,
            iban: req.subjectIban,
            customerId: req.customerId,
          },
          req.sources,
          req.requestType,
          nextPolicy
        );
        return {
          ...req,
          dueDate: calculateDueDate(
            req.intakeDate,
            nextPolicy.defaultSlaDays,
            req.extendedDays
          ),
          records: reEvaluated.records,
          redactionSummary: reEvaluated.summary,
          updatedAt: nowIso,
        };
      });

      const auditEntry: AuditLogEntry = {
        id: makeUniqueId("aud"),
        timestamp: nowIso,
        requestId: "",
        actor: "DPO",
        actorName: nextPolicy.dpoDefaultReviewer,
        action: "RETENTION_POLICY_UPDATED",
        summary: `Updated statutory schedule (${nextPolicy.taxRetentionYears}y tax, ${nextPolicy.payrollRetentionYears}y payroll) and re-evaluated open DSARs.`,
        minutesSaved: 20,
      };

      await persistWorkspace({
        ...workspace,
        policy: nextPolicy,
        requests: updatedReqs,
        auditLog: [auditEntry, ...workspace.auditLog],
      });
      pushToast(
        "success",
        `Policy saved (${nextPolicy.taxRetentionYears}-year tax rule) and open requests re-evaluated.`
      );
    },
    [persistWorkspace, pushToast, workspace]
  );

  const dispatchOutboxNotification = useCallback(
    async (params: {
      requestId: string;
      channel: OutboxMessage["channel"];
      recipient: string;
      subject: string;
      bodyPreview: string;
      payloadJson: Record<string, unknown>;
    }) => {
      const nowIso = new Date().toISOString();
      let deliveryStatus: OutboxMessage["deliveryStatus"] = "QUEUED";

      try {
        const res = await fetch("/api/webhooks/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            webhookUrl: byokConfig.webhookUrl || undefined,
            channel: params.channel,
            recipient: params.recipient,
            subject: params.subject,
            payload: params.payloadJson,
          }),
        });
        const data = (await res.json()) as {
          ok: boolean;
          status?: OutboxMessage["deliveryStatus"];
          error?: string;
        };
        if (data.status) deliveryStatus = data.status;
        if (!res.ok && data.error) {
          pushToast("error", data.error);
        } else {
          pushToast(
            "success",
            data.status === "DISPATCHED"
              ? `Dispatched notification to ${params.recipient}.`
              : `Logged outbox entry for ${params.recipient}.`
          );
        }
      } catch {
        deliveryStatus = "FAILED";
        pushToast("error", "Failed to reach outbox dispatch endpoint.");
      }

      const msg: OutboxMessage = {
        id: makeUniqueId("out"),
        timestamp: nowIso,
        channel: params.channel,
        recipient: params.recipient,
        subject: params.subject,
        bodyPreview: params.bodyPreview,
        payloadJson: params.payloadJson,
        deliveryStatus,
        requestId: params.requestId,
      };

      await persistWorkspace({
        ...workspace,
        outbox: [msg, ...workspace.outbox],
      });
    },
    [byokConfig.webhookUrl, persistWorkspace, pushToast, workspace]
  );

  const resetWorkspace = useCallback(async () => {
    const wsId = workspace.workspaceId;
    try {
      const res = await fetch(
        `/api/workspace?workspaceId=${encodeURIComponent(wsId)}`,
        { method: "POST" }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          workspace: DsarWorkspaceState;
          storageMode: "supabase" | "local-fallback";
        };
        setStorageMode(data.storageMode);
        setWorkspace(data.workspace);
        writeLocalWorkspace(data.workspace);
        if (data.workspace.requests.length > 0) {
          setSelectedRequestId(data.workspace.requests[0].id);
        }
        pushToast("success", "Cleanroom sandbox restored to realistic seed state.");
        return;
      }
    } catch {
      // Fallback below
    }
    const seeded = createSeedWorkspace(wsId);
    setWorkspace(seeded);
    writeLocalWorkspace(seeded);
    if (seeded.requests.length > 0) {
      setSelectedRequestId(seeded.requests[0].id);
    }
    pushToast("success", "Cleanroom sandbox restored locally.");
  }, [pushToast, workspace.workspaceId]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      workspace,
      storageMode,
      isLoading,
      isSaving,
      selectedRequestId,
      setSelectedRequestId,
      byokConfig,
      updateByokConfig,
      toasts,
      dismissToast,
      pushToast,
      createDsarRequest,
      appendSourceToRequest,
      verifySubjectIdentity,
      extendRequestSla,
      approveDpoSignoff,
      draftGdprLetter,
      updateResponseLetterText,
      updatePolicyConfig,
      dispatchOutboxNotification,
      resetWorkspace,
    }),
    [
      approveDpoSignoff,
      byokConfig,
      createDsarRequest,
      appendSourceToRequest,
      dismissToast,
      dispatchOutboxNotification,
      draftGdprLetter,
      extendRequestSla,
      isLoading,
      isSaving,
      pushToast,
      resetWorkspace,
      selectedRequestId,
      storageMode,
      toasts,
      updateByokConfig,
      updatePolicyConfig,
      updateResponseLetterText,
      verifySubjectIdentity,
      workspace,
    ]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider");
  }
  return ctx;
}
