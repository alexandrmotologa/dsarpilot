import { z } from "zod";
import { buildDeterministicGdprLetter, type DraftLetterInput } from "@/lib/ai/fallback";

export const AiDraftResponseSchema = z.object({
  letter: z.string().min(120).max(12_000),
});

export interface AiDraftResult {
  letter: string;
  engine: "gemini" | "openai" | "anthropic" | "deterministic-fallback";
  fallbackReason?: string;
}

type ProviderChoice = "auto" | "gemini" | "openai" | "anthropic" | "deterministic";

function buildPrompt(input: DraftLetterInput): string {
  const { request, policy } = input;
  const taxCount = request.records.filter(
    (r) => r.retentionVerdict === "RETAIN_STATUTORY_TAX"
  ).length;
  const legalCount = request.records.filter(
    (r) => r.retentionVerdict === "RETAIN_LEGAL_DEFENSE"
  ).length;
  const erasableCount = request.records.filter(
    (r) => r.retentionVerdict === "ELIGIBLE_FOR_ERASURE"
  ).length;

  const taxDetails = request.records
    .filter((r) => r.retentionVerdict === "RETAIN_STATUTORY_TAX")
    .map((r) => `${r.summary} (retained until ${r.retentionUntil ?? "statutory expiry"})`)
    .join("; ");

  return [
    "Draft a formal GDPR Data Protection Officer response letter in clean English.",
    "Return ONLY JSON matching {\"letter\": \"...\"} with no markdown fences and no em or en dashes.",
    "Facts you MUST preserve accurately (never invent counts or dates):",
    `- Controller: ${policy.controllerName} (${policy.controllerEmail})`,
    `- DPO Signatory: ${request.dpoReviewer || policy.dpoDefaultReviewer}`,
    `- Reference: ${request.referenceCode}`,
    `- Subject: ${request.subjectName} (${request.subjectEmail})`,
    `- Request Type: ${request.requestType}`,
    `- Intake Date: ${request.intakeDate}, Statutory Due Date: ${request.dueDate}`,
    `- Extended Days: ${request.extendedDays}${request.extensionJustification ? ` (${request.extensionJustification})` : ""}`,
    `- Total Discovered Records: ${request.redactionSummary.totalRecords}`,
    `- Eligible for Erasure: ${erasableCount}`,
    `- Statutory Tax Retention (GDPR Art. 17(3)(b), ${policy.taxRetentionYears}y): ${taxCount} (${taxDetails || "none"})`,
    `- Legal Defense Hold (GDPR Art. 17(3)(e)): ${legalCount}`,
    `- Third-Party PII Tokens Scrubbed (GDPR Art. 15(4)): ${request.redactionSummary.thirdPartyTokensScrubbed}`,
    `- Tone: ${input.tone === "concise_plain" ? "concise plain legal prose" : "formal EU DPO correspondence"}`,
    "Include Art. 77 supervisory authority notice.",
  ].join("\n");
}

function parseJsonLetter(rawText: string): string | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned) as unknown;
  const checked = AiDraftResponseSchema.safeParse(parsed);
  return checked.success ? checked.data.letter : null;
}

async function callGemini(apiKey: string, prompt: string): Promise<string> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  const letter = parseJsonLetter(text);
  if (!letter) throw new Error("Gemini returned invalid letter schema");
  return letter;
}

async function callOpenAi(apiKey: string, prompt: string): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: "You are a GDPR Data Protection Officer drafting legal notices. Respond only with JSON.",
        },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content ?? "";
  const letter = parseJsonLetter(text);
  if (!letter) throw new Error("OpenAI returned invalid letter schema");
  return letter;
}

async function callAnthropic(apiKey: string, prompt: string): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-3-5-haiku-latest",
      max_tokens: 1800,
      temperature: 0.2,
      messages: [{ role: "user", content: prompt }],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
  const data = (await res.json()) as {
    content?: Array<{ text?: string }>;
  };
  const text = data.content?.[0]?.text ?? "";
  const letter = parseJsonLetter(text);
  if (!letter) throw new Error("Anthropic returned invalid letter schema");
  return letter;
}

export async function generateGdprResponseLetter(
  input: DraftLetterInput,
  options?: { byokProvider?: "gemini" | "openai" | "anthropic"; byokApiKey?: string }
): Promise<AiDraftResult> {
  const prompt = buildPrompt(input);
  const envPref = (process.env.DSARPILOT_AI_PROVIDER || "auto") as ProviderChoice;

  if (options?.byokApiKey && options.byokApiKey.trim().length > 10) {
    const provider = options.byokProvider ?? "gemini";
    try {
      const letter =
        provider === "openai"
          ? await callOpenAi(options.byokApiKey.trim(), prompt)
          : provider === "anthropic"
            ? await callAnthropic(options.byokApiKey.trim(), prompt)
            : await callGemini(options.byokApiKey.trim(), prompt);
      return { letter, engine: provider };
    } catch (err) {
      return {
        letter: buildDeterministicGdprLetter(input),
        engine: "deterministic-fallback",
        fallbackReason:
          err instanceof Error ? err.message : "BYOK provider unavailable",
      };
    }
  }

  if (envPref === "deterministic") {
    return {
      letter: buildDeterministicGdprLetter(input),
      engine: "deterministic-fallback",
      fallbackReason: "Configured for deterministic template drafting",
    };
  }

  const order: Array<"gemini" | "openai" | "anthropic"> =
    envPref === "gemini" || envPref === "openai" || envPref === "anthropic"
      ? [envPref]
      : ["gemini", "openai", "anthropic"];

  for (const provider of order) {
    const key =
      provider === "gemini"
        ? process.env.GEMINI_API_KEY
        : provider === "openai"
          ? process.env.OPENAI_API_KEY
          : process.env.ANTHROPIC_API_KEY;
    if (!key || !key.trim()) continue;
    try {
      const letter =
        provider === "openai"
          ? await callOpenAi(key.trim(), prompt)
          : provider === "anthropic"
            ? await callAnthropic(key.trim(), prompt)
            : await callGemini(key.trim(), prompt);
      return { letter, engine: provider };
    } catch {
      // Try next configured provider or fall back to deterministic template
    }
  }

  return {
    letter: buildDeterministicGdprLetter(input),
    engine: "deterministic-fallback",
    fallbackReason: "Deterministic GDPR Art. 12-17 template active",
  };
}
