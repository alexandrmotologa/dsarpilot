import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateGdprResponseLetter } from "@/lib/ai/client";
import { buildDeterministicGdprLetter } from "@/lib/ai/fallback";
import { enforceAiRateLimit } from "@/lib/ai/rate-limit";

const DraftRequestSchema = z.object({
  tone: z.enum(["formal_eu", "concise_plain"]).default("formal_eu"),
  byokProvider: z.enum(["gemini", "openai", "anthropic"]).optional(),
  byokApiKey: z.string().max(256).optional(),
  policy: z.object({
    controllerName: z.string().min(2).max(140),
    controllerEmail: z.string().email(),
    dpoDefaultReviewer: z.string().min(2).max(120),
    taxRetentionYears: z.union([z.literal(5), z.literal(7)]),
  }),
  request: z.object({
    referenceCode: z.string().min(3).max(60),
    requestType: z.enum([
      "ART_15_ACCESS",
      "ART_17_ERASURE",
      "HYBRID_ACCESS_ERASURE",
    ]),
    subjectName: z.string().min(1).max(120),
    subjectEmail: z.string().email(),
    intakeDate: z.string().min(8).max(32),
    dueDate: z.string().min(8).max(32),
    extendedDays: z.number().int().min(0).max(60),
    extensionJustification: z.string().max(500).default(""),
    identityVerified: z.boolean(),
    dpoReviewer: z.string().max(120).default(""),
    records: z.array(
      z.object({
        id: z.string(),
        summary: z.string(),
        retentionVerdict: z.enum([
          "ELIGIBLE_FOR_ERASURE",
          "RETAIN_STATUTORY_TAX",
          "RETAIN_LEGAL_DEFENSE",
          "EXPORT_WITH_REDACTION",
        ]),
        retentionUntil: z.string().nullable(),
      })
    ),
    redactionSummary: z.object({
      totalRecords: z.number().int().min(0),
      erasableCount: z.number().int().min(0),
      taxRetentionCount: z.number().int().min(0),
      legalHoldCount: z.number().int().min(0),
      exportWithRedactionCount: z.number().int().min(0),
      thirdPartyTokensScrubbed: z.number().int().min(0),
      verifiedZeroLeaks: z.boolean(),
      leakedIndicators: z.array(z.string()),
      subjectIdentifiersPreserved: z.number().int().min(0),
    }),
  }),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = DraftRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Draft request validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const clientIp =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1";

  const draftInput = {
    request: parsed.data.request as Parameters<
      typeof buildDeterministicGdprLetter
    >[0]["request"],
    policy: parsed.data.policy,
    tone: parsed.data.tone,
  };

  const limit = await enforceAiRateLimit(clientIp);
  if (!limit.allowed) {
    return NextResponse.json({
      letter: buildDeterministicGdprLetter(draftInput),
      engine: "deterministic-fallback",
      rateLimited: true,
      notice: limit.reason,
      retryAfterSec: limit.retryAfterSec,
    });
  }

  const result = await generateGdprResponseLetter(draftInput, {
    byokProvider: parsed.data.byokProvider,
    byokApiKey: parsed.data.byokApiKey,
  });

  return NextResponse.json({
    letter: result.letter,
    engine: result.engine,
    rateLimited: false,
    notice: result.fallbackReason,
  });
}
