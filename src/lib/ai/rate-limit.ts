import { isSupabaseConfigured, supabaseRequest } from "@/lib/storage/supabase-server";
import { hashIp } from "@/lib/utils/security";

const WINDOW_MS = 2 * 60 * 1000; // 2 minutes
const MAX_PER_WINDOW = 5;
const MAX_PER_DAY_IP = 25;
const MAX_PER_DAY_GLOBAL = 120;

interface RateRecord {
  key: string;
  window_hits: number[];
  day_key: string;
  day_count: number;
}

const memoryLimits = new Map<string, RateRecord>();

function todayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

async function checkAndIncrementBucket(
  bucketKey: string,
  maxWindow: number | null,
  maxDay: number
): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const now = Date.now();
  const dayKey = todayUtcKey();

  if (isSupabaseConfigured()) {
    try {
      const existing = await supabaseRequest<RateRecord[]>(
        `dsarpilot_rate_limits?key=eq.${encodeURIComponent(bucketKey)}&select=key,window_hits,day_key,day_count`
      );
      const row = existing[0] ?? {
        key: bucketKey,
        window_hits: [],
        day_key: dayKey,
        day_count: 0,
      };
      const recentHits = (row.window_hits ?? []).filter(
        (ts) => now - Number(ts) < WINDOW_MS
      );
      const dayCount = row.day_key === dayKey ? Number(row.day_count ?? 0) : 0;

      if (maxWindow !== null && recentHits.length >= maxWindow) {
        const oldest = Math.min(...recentHits.map(Number));
        return {
          allowed: false,
          retryAfterSec: Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000)),
        };
      }
      if (dayCount >= maxDay) {
        return { allowed: false, retryAfterSec: 3600 };
      }

      const nextRecord: RateRecord = {
        key: bucketKey,
        window_hits: [...recentHits, now],
        day_key: dayKey,
        day_count: dayCount + 1,
      };
      await supabaseRequest("dsarpilot_rate_limits", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates" },
        body: JSON.stringify(nextRecord),
      });
      return { allowed: true };
    } catch {
      // Fallback gracefully to in-memory limiter if Supabase is unreachable
    }
  }

  const row = memoryLimits.get(bucketKey) ?? {
    key: bucketKey,
    window_hits: [],
    day_key: dayKey,
    day_count: 0,
  };
  const recentHits = row.window_hits.filter((ts) => now - ts < WINDOW_MS);
  const dayCount = row.day_key === dayKey ? row.day_count : 0;

  if (maxWindow !== null && recentHits.length >= maxWindow) {
    const oldest = Math.min(...recentHits);
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  if (dayCount >= maxDay) {
    return { allowed: false, retryAfterSec: 3600 };
  }

  memoryLimits.set(bucketKey, {
    key: bucketKey,
    window_hits: [...recentHits, now],
    day_key: dayKey,
    day_count: dayCount + 1,
  });
  return { allowed: true };
}

export async function enforceAiRateLimit(
  clientIp: string
): Promise<{ allowed: boolean; reason?: string; retryAfterSec?: number }> {
  const ipKey = `ip:${hashIp(clientIp)}`;
  const ipCheck = await checkAndIncrementBucket(
    ipKey,
    MAX_PER_WINDOW,
    MAX_PER_DAY_IP
  );
  if (!ipCheck.allowed) {
    return {
      allowed: false,
      reason: "Per-IP AI drafting rate limit reached; using deterministic GDPR template.",
      retryAfterSec: ipCheck.retryAfterSec,
    };
  }

  const globalCheck = await checkAndIncrementBucket(
    "global:ai_draft",
    null,
    MAX_PER_DAY_GLOBAL
  );
  if (!globalCheck.allowed) {
    return {
      allowed: false,
      reason: "Daily global AI drafting cap reached; using deterministic GDPR template.",
      retryAfterSec: globalCheck.retryAfterSec,
    };
  }

  return { allowed: true };
}
