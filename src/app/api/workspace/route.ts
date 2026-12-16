import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSeedWorkspace } from "@/lib/data/seed";
import {
  isSupabaseConfigured,
  loadWorkspaceFromSupabase,
  saveWorkspaceToSupabase,
} from "@/lib/storage/supabase-server";
import type { DsarWorkspaceState } from "@/lib/storage/types";
import { MAX_TRANSCRIPT_CHARS } from "@/lib/utils/constants";

const SafeIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,80}$/, "Invalid identifier format");

const WorkspaceIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{3,48}$/, "Invalid workspace ID format");

const RedactionSpanSchema = z.object({
  start: z.number().int().min(0),
  end: z.number().int().min(0),
  piiType: z.enum(["email", "phone", "iban", "tax_id", "person_name"]),
  originalPreview: z.string().max(120),
  replacementToken: z.string().max(120),
});

const SystemDumpSourceSchema = z.object({
  id: SafeIdSchema,
  name: z.string().min(1).max(160),
  systemType: z.enum(["CRM", "SUPPORT", "BILLING", "TELEMETRY"]),
  format: z.enum(["csv", "json", "txt"]),
  rawContent: z.string().max(MAX_TRANSCRIPT_CHARS + 500),
  charCount: z.number().int().min(0),
  uploadedAt: z.string().max(64),
});

const DiscoveredRecordSchema = z.object({
  id: z.string().min(1).max(120),
  sourceId: SafeIdSchema,
  sourceName: z.string().max(160),
  systemType: z.enum(["CRM", "SUPPORT", "BILLING", "TELEMETRY"]),
  category: z.enum([
    "crm_profile",
    "marketing_profile",
    "analytics_events",
    "support_chat",
    "tax_invoice_ledger",
    "statutory_payroll",
    "active_legal_hold",
    "open_chargeback",
  ]),
  recordDate: z.string().max(32),
  summary: z.string().max(300),
  matchedIdentifiers: z.array(z.string().max(160)).max(20),
  retentionVerdict: z.enum([
    "ELIGIBLE_FOR_ERASURE",
    "RETAIN_STATUTORY_TAX",
    "RETAIN_LEGAL_DEFENSE",
    "EXPORT_WITH_REDACTION",
  ]),
  retentionReason: z.string().max(600),
  legalBasis: z.string().max(120),
  retentionUntil: z.string().max(32).nullable(),
  originalText: z.string().max(MAX_TRANSCRIPT_CHARS + 500),
  scrubbedText: z.string().max(MAX_TRANSCRIPT_CHARS + 2000),
  redactionSpans: z.array(RedactionSpanSchema).max(500),
  thirdPartyTokensCount: z.number().int().min(0),
  purged: z.boolean(),
});

const DsarRequestSchema = z.object({
  id: SafeIdSchema,
  referenceCode: z.string().min(3).max(60),
  requestType: z.enum([
    "ART_15_ACCESS",
    "ART_17_ERASURE",
    "HYBRID_ACCESS_ERASURE",
  ]),
  subjectName: z.string().min(1).max(140),
  subjectEmail: z.string().email(),
  subjectPhone: z.string().max(60),
  subjectIban: z.string().max(60),
  customerId: z.string().max(80),
  identityVerified: z.boolean(),
  verificationMethod: z.enum([
    "pending",
    "signed_portal_session",
    "government_id_check",
    "dkim_verified_email",
  ]),
  intakeDate: z.string().max(32),
  dueDate: z.string().max(32),
  extendedDays: z.number().int().min(0).max(60),
  extensionJustification: z.string().max(600),
  status: z.enum([
    "INTAKE",
    "IDENTITY_PENDING",
    "DISCOVERY_COMPLETE",
    "DPO_REVIEW",
    "COMPLETED",
  ]),
  dpoSignoff: z.boolean(),
  dpoReviewer: z.string().max(140),
  dpoNotes: z.string().max(600),
  sources: z.array(SystemDumpSourceSchema).max(20),
  records: z.array(DiscoveredRecordSchema).max(600),
  redactionSummary: z.object({
    totalRecords: z.number().int().min(0),
    erasableCount: z.number().int().min(0),
    taxRetentionCount: z.number().int().min(0),
    legalHoldCount: z.number().int().min(0),
    exportWithRedactionCount: z.number().int().min(0),
    thirdPartyTokensScrubbed: z.number().int().min(0),
    verifiedZeroLeaks: z.boolean(),
    leakedIndicators: z.array(z.string().max(200)).max(100),
    subjectIdentifiersPreserved: z.number().int().min(0),
  }),
  responseLetter: z.string().max(20_000),
  aiEngine: z.string().max(60),
  createdAt: z.string().max(64),
  updatedAt: z.string().max(64),
});

const AuditLogEntrySchema = z.object({
  id: SafeIdSchema,
  timestamp: z.string().max(64),
  requestId: z.string().max(80),
  actor: z.enum(["SYSTEM", "DPO", "ANALYST"]),
  actorName: z.string().max(140),
  action: z.string().max(80),
  summary: z.string().max(600),
  minutesSaved: z.number().int().min(0).max(10_000),
});

const OutboxMessageSchema = z.object({
  id: SafeIdSchema,
  timestamp: z.string().max(64),
  channel: z.enum(["SLACK_DPO", "SUBJECT_EMAIL", "WEBHOOK"]),
  recipient: z.string().max(180),
  subject: z.string().max(240),
  bodyPreview: z.string().max(600),
  payloadJson: z.record(z.string(), z.unknown()),
  deliveryStatus: z.enum(["QUEUED", "DISPATCHED", "FAILED"]),
  requestId: z.string().max(80),
});

const WorkspaceSaveSchema = z.object({
  workspaceId: WorkspaceIdSchema,
  version: z.number().int().min(1),
  policy: z
    .object({
      taxRetentionYears: z.union([z.literal(5), z.literal(7)]),
      payrollRetentionYears: z.union([z.literal(5), z.literal(7)]),
      defaultSlaDays: z.number().int().min(1).max(90),
      dueSoonThresholdDays: z.number().int().min(1).max(30),
      criticalThresholdDays: z.number().int().min(0).max(29),
      redactionPrefix: z.string().min(3).max(40),
      scrubThirdPartyNames: z.boolean(),
      scrubThirdPartyIbans: z.boolean(),
      dpoDefaultReviewer: z.string().min(2).max(120),
      controllerName: z.string().min(2).max(140),
      controllerEmail: z.string().email(),
    })
    .refine(
      (p) => p.criticalThresholdDays < p.dueSoonThresholdDays,
      "criticalThresholdDays must be strictly less than dueSoonThresholdDays"
    ),
  requests: z.array(DsarRequestSchema).max(100),
  auditLog: z.array(AuditLogEntrySchema).max(400),
  outbox: z.array(OutboxMessageSchema).max(200),
  updatedAt: z.string().max(64),
});

function resolveWorkspaceId(req: NextRequest): string | null {
  const raw = req.nextUrl.searchParams.get("workspaceId") || "default-cleanroom";
  const parsed = WorkspaceIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function GET(req: NextRequest) {
  const workspaceId = resolveWorkspaceId(req);
  if (!workspaceId) {
    return NextResponse.json({ error: "Invalid workspace ID" }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      storageMode: "local-fallback",
      workspace: createSeedWorkspace(workspaceId),
    });
  }

  try {
    const workspace = await loadWorkspaceFromSupabase(workspaceId);
    return NextResponse.json({
      storageMode: "supabase",
      workspace,
    });
  } catch (err) {
    return NextResponse.json(
      {
        storageMode: "local-fallback",
        workspace: createSeedWorkspace(workspaceId),
        warning: err instanceof Error ? err.message : "Supabase unavailable",
      },
      { status: 200 }
    );
  }
}

export async function PUT(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = WorkspaceSaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Workspace payload validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const state = parsed.data as DsarWorkspaceState;

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      storageMode: "local-fallback",
    });
  }

  try {
    await saveWorkspaceToSupabase(state);
    return NextResponse.json({
      ok: true,
      storageMode: "supabase",
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        storageMode: "local-fallback",
        error: err instanceof Error ? err.message : "Failed to persist workspace",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const workspaceId = resolveWorkspaceId(req);
  if (!workspaceId) {
    return NextResponse.json({ error: "Invalid workspace ID" }, { status: 400 });
  }

  const seeded = createSeedWorkspace(workspaceId);
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      storageMode: "local-fallback",
      workspace: seeded,
    });
  }

  try {
    await saveWorkspaceToSupabase(seeded);
    return NextResponse.json({
      ok: true,
      storageMode: "supabase",
      workspace: seeded,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        storageMode: "local-fallback",
        workspace: seeded,
        error: err instanceof Error ? err.message : "Reset failed",
      },
      { status: 500 }
    );
  }
}
