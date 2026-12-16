import { createSeedWorkspace } from "@/lib/data/seed";
import type {
  AuditLogEntry,
  DsarRequest,
  DsarWorkspaceState,
  OutboxMessage,
  RetentionPolicyConfig,
} from "@/lib/storage/types";

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_API_KEY?.trim() &&
      process.env.DSARPILOT_SERVER_DB_SECRET?.trim()
  );
}

export async function supabaseRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const url = process.env.SUPABASE_URL?.trim();
  const apiKey = process.env.SUPABASE_API_KEY?.trim();
  const secret = process.env.DSARPILOT_SERVER_DB_SECRET?.trim();
  if (!url || !apiKey || !secret) {
    throw new Error("Supabase environment variables are not configured.");
  }

  const headers = new Headers(init.headers);
  headers.set("apikey", apiKey);
  headers.set("Authorization", `Bearer ${apiKey}`);
  headers.set("Content-Type", "application/json");
  headers.set("x-dsarpilot-server-secret", secret);

  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
    signal: init.signal ?? AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Supabase REST error ${response.status}: ${errText.slice(0, 240)}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

interface WorkspaceRow {
  id: string;
  version: number;
  policy: RetentionPolicyConfig;
  metrics: Record<string, unknown>;
  updated_at: string;
}

interface RequestRow {
  workspace_id: string;
  id: string;
  reference_code: string;
  request_type: DsarRequest["requestType"];
  subject_name: string;
  subject_email: string;
  subject_phone: string;
  subject_iban: string;
  customer_id: string;
  identity_verified: boolean;
  verification_method: DsarRequest["verificationMethod"];
  intake_date: string;
  due_date: string;
  extended_days: number;
  extension_justification: string;
  status: DsarRequest["status"];
  dpo_signoff: boolean;
  dpo_reviewer: string;
  dpo_notes: string;
  sources: DsarRequest["sources"];
  records: DsarRequest["records"];
  redaction_summary: DsarRequest["redactionSummary"];
  response_letter: string;
  ai_engine: string;
  created_at: string;
  updated_at: string;
}

interface AuditRow {
  workspace_id: string;
  id: string;
  timestamp: string;
  request_id: string;
  actor: AuditLogEntry["actor"];
  actor_name: string;
  action: string;
  summary: string;
  minutes_saved: number;
}

interface OutboxRow {
  workspace_id: string;
  id: string;
  timestamp: string;
  channel: OutboxMessage["channel"];
  recipient: string;
  subject: string;
  body_preview: string;
  payload_json: Record<string, unknown>;
  delivery_status: OutboxMessage["deliveryStatus"];
  request_id: string;
}

function mapRequestRow(r: RequestRow): DsarRequest {
  return {
    id: r.id,
    referenceCode: r.reference_code,
    requestType: r.request_type,
    subjectName: r.subject_name,
    subjectEmail: r.subject_email,
    subjectPhone: r.subject_phone ?? "",
    subjectIban: r.subject_iban ?? "",
    customerId: r.customer_id ?? "",
    identityVerified: Boolean(r.identity_verified),
    verificationMethod: r.verification_method ?? "pending",
    intakeDate: r.intake_date,
    dueDate: r.due_date,
    extendedDays: Number(r.extended_days ?? 0),
    extensionJustification: r.extension_justification ?? "",
    status: r.status,
    dpoSignoff: Boolean(r.dpo_signoff),
    dpoReviewer: r.dpo_reviewer ?? "",
    dpoNotes: r.dpo_notes ?? "",
    sources: Array.isArray(r.sources) ? r.sources : [],
    records: Array.isArray(r.records) ? r.records : [],
    redactionSummary: r.redaction_summary,
    responseLetter: r.response_letter ?? "",
    aiEngine: r.ai_engine ?? "deterministic-fallback",
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function loadWorkspaceFromSupabase(
  workspaceId: string
): Promise<DsarWorkspaceState> {
  const wsRows = await supabaseRequest<WorkspaceRow[]>(
    `dsarpilot_workspaces?id=eq.${encodeURIComponent(workspaceId)}&select=*`
  );

  if (!wsRows || wsRows.length === 0) {
    const seeded = createSeedWorkspace(workspaceId);
    await saveWorkspaceToSupabase(seeded);
    return seeded;
  }

  const ws = wsRows[0];
  const [reqRows, auditRows, outboxRows] = await Promise.all([
    supabaseRequest<RequestRow[]>(
      `dsarpilot_requests?workspace_id=eq.${encodeURIComponent(workspaceId)}&order=due_date.asc`
    ),
    supabaseRequest<AuditRow[]>(
      `dsarpilot_audit_log?workspace_id=eq.${encodeURIComponent(workspaceId)}&order=timestamp.desc`
    ),
    supabaseRequest<OutboxRow[]>(
      `dsarpilot_outbox?workspace_id=eq.${encodeURIComponent(workspaceId)}&order=timestamp.desc`
    ),
  ]);

  return {
    workspaceId: ws.id,
    version: ws.version ?? 1,
    policy: ws.policy,
    requests: (reqRows ?? []).map(mapRequestRow),
    auditLog: (auditRows ?? []).map((a) => ({
      id: a.id,
      timestamp: a.timestamp,
      requestId: a.request_id,
      actor: a.actor,
      actorName: a.actor_name,
      action: a.action,
      summary: a.summary,
      minutesSaved: a.minutes_saved,
    })),
    outbox: (outboxRows ?? []).map((o) => ({
      id: o.id,
      timestamp: o.timestamp,
      channel: o.channel,
      recipient: o.recipient,
      subject: o.subject,
      bodyPreview: o.body_preview,
      payloadJson: o.payload_json ?? {},
      deliveryStatus: o.delivery_status,
      requestId: o.request_id,
    })),
    updatedAt: ws.updated_at ?? new Date().toISOString(),
  };
}

export async function saveWorkspaceToSupabase(
  state: DsarWorkspaceState
): Promise<void> {
  const wsId = state.workspaceId;
  const metrics = {
    totalRequests: state.requests.length,
    completedCount: state.requests.filter((r) => r.status === "COMPLETED").length,
    totalTokensScrubbed: state.requests.reduce(
      (sum, r) => sum + (r.redactionSummary?.thirdPartyTokensScrubbed ?? 0),
      0
    ),
  };

  await supabaseRequest("dsarpilot_workspaces", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({
      id: wsId,
      version: state.version,
      policy: state.policy,
      metrics,
      updated_at: new Date().toISOString(),
    }),
  });

  // Upsert first so network/constraint errors never wipe existing rows before replacement
  if (state.requests.length > 0) {
    await supabaseRequest("dsarpilot_requests", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify(
        state.requests.map((r) => ({
          workspace_id: wsId,
          id: r.id,
          reference_code: r.referenceCode,
          request_type: r.requestType,
          subject_name: r.subjectName,
          subject_email: r.subjectEmail,
          subject_phone: r.subjectPhone,
          subject_iban: r.subjectIban,
          customer_id: r.customerId,
          identity_verified: r.identityVerified,
          verification_method: r.verificationMethod,
          intake_date: r.intakeDate,
          due_date: r.dueDate,
          extended_days: r.extendedDays,
          extension_justification: r.extensionJustification,
          status: r.status,
          dpo_signoff: r.dpoSignoff,
          dpo_reviewer: r.dpoReviewer,
          dpo_notes: r.dpoNotes,
          sources: r.sources,
          records: r.records,
          redaction_summary: r.redactionSummary,
          response_letter: r.responseLetter,
          ai_engine: r.aiEngine,
          created_at: r.createdAt,
          updated_at: r.updatedAt,
        }))
      ),
    });
  }

  if (state.auditLog.length > 0) {
    await supabaseRequest("dsarpilot_audit_log", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify(
        state.auditLog.map((a) => ({
          workspace_id: wsId,
          id: a.id,
          timestamp: a.timestamp,
          request_id: a.requestId,
          actor: a.actor,
          actor_name: a.actorName,
          action: a.action,
          summary: a.summary,
          minutes_saved: a.minutesSaved,
        }))
      ),
    });
  }

  if (state.outbox.length > 0) {
    await supabaseRequest("dsarpilot_outbox", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify(
        state.outbox.map((o) => ({
          workspace_id: wsId,
          id: o.id,
          timestamp: o.timestamp,
          channel: o.channel,
          recipient: o.recipient,
          subject: o.subject,
          body_preview: o.bodyPreview,
          payload_json: o.payloadJson,
          delivery_status: o.deliveryStatus,
          request_id: o.requestId,
        }))
      ),
    });
  }

  // Delete only stale rows that are no longer in the workspace state
  const deleteStale = async (table: string, ids: string[]) => {
    const safeIds = ids.filter((id) => /^[a-zA-Z0-9_-]{1,80}$/.test(id));
    const filter =
      safeIds.length > 0
        ? `${table}?workspace_id=eq.${encodeURIComponent(wsId)}&id=not.in.(${safeIds.join(",")})`
        : `${table}?workspace_id=eq.${encodeURIComponent(wsId)}`;
    await supabaseRequest(filter, { method: "DELETE" });
  };

  await Promise.all([
    deleteStale("dsarpilot_requests", state.requests.map((r) => r.id)),
    deleteStale("dsarpilot_audit_log", state.auditLog.map((a) => a.id)),
    deleteStale("dsarpilot_outbox", state.outbox.map((o) => o.id)),
  ]);
}
