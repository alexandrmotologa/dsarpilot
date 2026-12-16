import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSeedWorkspace } from "@/lib/data/seed";
import {
  isSupabaseConfigured,
  loadWorkspaceFromSupabase,
  saveWorkspaceToSupabase,
} from "@/lib/storage/supabase-server";
import type { DsarWorkspaceState } from "@/lib/storage/types";

const WorkspaceIdSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{3,48}$/, "Invalid workspace ID format");

const WorkspaceSaveSchema = z.object({
  workspaceId: WorkspaceIdSchema,
  version: z.number().int().min(1),
  policy: z.object({
    taxRetentionYears: z.union([z.literal(5), z.literal(7)]),
    payrollRetentionYears: z.union([z.literal(5), z.literal(7)]),
    defaultSlaDays: z.number().int().min(1).max(90),
    dueSoonThresholdDays: z.number().int().min(1).max(30),
    criticalThresholdDays: z.number().int().min(0).max(15),
    redactionPrefix: z.string().min(3).max(40),
    scrubThirdPartyNames: z.boolean(),
    scrubThirdPartyIbans: z.boolean(),
    dpoDefaultReviewer: z.string().min(2).max(120),
    controllerName: z.string().min(2).max(140),
    controllerEmail: z.string().email(),
  }),
  requests: z.array(z.any()).max(100),
  auditLog: z.array(z.any()).max(400),
  outbox: z.array(z.any()).max(200),
  updatedAt: z.string(),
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
