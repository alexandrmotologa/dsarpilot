import { describe, expect, it } from "vitest";
import {
  escapeCsvCell,
  isPrivateOrReservedIp,
  validatePublicWebhookUrl,
} from "@/lib/utils/security";

describe("CSV formula injection escaping", () => {
  it("neutralizes dangerous formula prefixes per RFC 4180", () => {
    expect(escapeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    expect(escapeCsvCell("@import")).toBe("'@import");
    expect(escapeCsvCell('hello, "world"')).toBe('"hello, ""world"""');
    expect(escapeCsvCell("normal text")).toBe("normal text");
  });
});

describe("Anti-SSRF webhook URL validation", () => {
  it("identifies private and reserved IPv4/IPv6 addresses", () => {
    expect(isPrivateOrReservedIp("127.0.0.1")).toBe(true);
    expect(isPrivateOrReservedIp("10.0.0.5")).toBe(true);
    expect(isPrivateOrReservedIp("172.16.10.2")).toBe(true);
    expect(isPrivateOrReservedIp("192.168.1.20")).toBe(true);
    expect(isPrivateOrReservedIp("169.254.169.254")).toBe(true);
    expect(isPrivateOrReservedIp("::1")).toBe(true);
    expect(isPrivateOrReservedIp("fc00::1")).toBe(true);
    expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
  });

  it("blocks localhost, metadata endpoints, embedded credentials, and non-HTTP schemes", async () => {
    expect((await validatePublicWebhookUrl("http://localhost:3000/hook")).ok).toBe(false);
    expect((await validatePublicWebhookUrl("http://169.254.169.254/latest/meta-data")).ok).toBe(false);
    expect((await validatePublicWebhookUrl("https://user:pass@93.184.216.34/hook")).ok).toBe(false);
    expect((await validatePublicWebhookUrl("file:///etc/passwd")).ok).toBe(false);
    expect((await validatePublicWebhookUrl("https://93.184.216.34/webhook")).ok).toBe(true);
  });
});
