import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { validatePublicWebhookUrl } from "@/lib/utils/security";

const WebhookDispatchSchema = z.object({
  webhookUrl: z.string().url().max(500).optional(),
  channel: z.enum(["SLACK_DPO", "SUBJECT_EMAIL", "WEBHOOK"]),
  recipient: z.string().min(1).max(160),
  subject: z.string().min(1).max(200),
  payload: z.record(z.string(), z.unknown()),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = WebhookDispatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Webhook payload validation failed", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const targetUrl =
    parsed.data.webhookUrl?.trim() ||
    process.env.DSARPILOT_OUTBOX_WEBHOOK_URL?.trim() ||
    "";

  if (!targetUrl) {
    return NextResponse.json({
      ok: true,
      deliveredExternally: false,
      status: "QUEUED",
      message:
        "Recorded in compliance outbox. Configure a public webhook URL in Settings to send live HTTP notifications.",
    });
  }

  const check = await validatePublicWebhookUrl(targetUrl);
  if (!check.ok) {
    return NextResponse.json(
      {
        ok: false,
        deliveredExternally: false,
        status: "FAILED",
        error: check.error,
      },
      { status: 400 }
    );
  }

  try {
    const outboundRes = await fetch(check.url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "dsarpilot-dpo-outbox/1.0",
      },
      body: JSON.stringify({
        source: "dsarpilot",
        channel: parsed.data.channel,
        recipient: parsed.data.recipient,
        subject: parsed.data.subject,
        payload: parsed.data.payload,
        dispatchedAt: new Date().toISOString(),
      }),
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });

    if (!outboundRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          deliveredExternally: false,
          status: "FAILED",
          error: `Webhook endpoint returned HTTP ${outboundRes.status}`,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      deliveredExternally: true,
      status: "DISPATCHED",
      httpStatus: outboundRes.status,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        deliveredExternally: false,
        status: "FAILED",
        error: err instanceof Error ? err.message : "Webhook network error",
      },
      { status: 502 }
    );
  }
}
