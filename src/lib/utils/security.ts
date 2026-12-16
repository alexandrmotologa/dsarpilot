import { createHash } from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
export {
  MAX_UPLOAD_BYTES,
  MAX_TRANSCRIPT_CHARS,
  MAX_RECORDS_PER_SOURCE,
  escapeCsvCell,
} from "@/lib/utils/constants";

export function hashIp(ip: string): string {
  return createHash("sha256").update(ip.trim() || "unknown").digest("hex").slice(0, 32);
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (!cleaned) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  const ipv4Mapped = cleaned.startsWith("::ffff:") ? cleaned.slice(7) : cleaned;

  if (net.isIPv4(ipv4Mapped)) {
    const octets = ipv4Mapped.split(".").map((n) => Number.parseInt(n, 10));
    if (octets.length !== 4 || octets.some((o) => Number.isNaN(o))) return true;
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === "::" || cleaned === "::1") return true;
    if (cleaned.startsWith("fc") || cleaned.startsWith("fd")) return true; // ULA fc00::/7
    if (
      cleaned.startsWith("fe8") ||
      cleaned.startsWith("fe9") ||
      cleaned.startsWith("fea") ||
      cleaned.startsWith("feb")
    ) {
      return true; // link-local fe80::/10
    }
    return false;
  }

  return true;
}

export async function validatePublicWebhookUrl(
  rawUrl: string
): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Invalid webhook URL format." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      ok: false,
      error: "Webhook URL must use https:// or http://.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: "Webhook URL must not embed credentials.",
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    return {
      ok: false,
      error: "Localhost and internal hostnames are blocked by anti-SSRF policy.",
    };
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return {
        ok: false,
        error: "Private, loopback, or link-local IP targets are blocked.",
      };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      return { ok: false, error: "Webhook hostname could not be resolved." };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          ok: false,
          error:
            "Webhook hostname resolved to a private or reserved network address.",
        };
      }
    }
  } catch {
    return {
      ok: false,
      error: "DNS resolution failed for webhook hostname.",
    };
  }

  return { ok: true, url: parsed };
}
