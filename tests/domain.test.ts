import { describe, expect, it } from "vitest";
import { createSeedWorkspace, DEFAULT_POLICY } from "@/lib/data/seed";
import { discoverSubjectRecords, parseCsvRecords } from "@/lib/domain/discovery";
import { scrubThirdPartyPii, verifyZeroThirdPartyLeaks } from "@/lib/domain/redactor";
import { classifyRecordRetention } from "@/lib/domain/retention";
import {
  calculateDueDate,
  evaluateSla,
  validateArt12Extension,
} from "@/lib/domain/sla";

describe("30-day SLA math and Art. 12(3) extensions", () => {
  it("calculates exact 30-day statutory due date and extension", () => {
    expect(calculateDueDate("2026-11-01", 30, 0)).toBe("2026-12-01");
    expect(calculateDueDate("2026-11-01", 30, 60)).toBe("2027-01-30");
  });

  it("classifies SLA health states accurately", () => {
    const policy = {
      dueSoonThresholdDays: 10,
      criticalThresholdDays: 3,
    };

    expect(
      evaluateSla(
        {
          intakeDate: "2026-11-01",
          dueDate: "2026-12-01",
          extendedDays: 0,
          status: "DISCOVERY_COMPLETE",
        },
        policy,
        "2026-11-10T12:00:00Z"
      ).health
    ).toBe("ON_TRACK");

    expect(
      evaluateSla(
        {
          intakeDate: "2026-11-01",
          dueDate: "2026-12-01",
          extendedDays: 0,
          status: "DISCOVERY_COMPLETE",
        },
        policy,
        "2026-11-24T12:00:00Z"
      ).health
    ).toBe("DUE_SOON");

    expect(
      evaluateSla(
        {
          intakeDate: "2026-11-01",
          dueDate: "2026-12-01",
          extendedDays: 0,
          status: "DPO_REVIEW",
        },
        policy,
        "2026-11-29T12:00:00Z"
      ).health
    ).toBe("CRITICAL");

    expect(
      evaluateSla(
        {
          intakeDate: "2026-11-01",
          dueDate: "2026-12-01",
          extendedDays: 0,
          status: "DPO_REVIEW",
        },
        policy,
        "2026-12-03T12:00:00Z"
      ).health
    ).toBe("OVERDUE");
  });

  it("requires valid 60-day justification for Art. 12(3) extension", () => {
    expect(validateArt12Extension(30, "Too short justification").valid).toBe(false);
    expect(validateArt12Extension(60, "Short").valid).toBe(false);
    expect(
      validateArt12Extension(
        60,
        "Multi-jurisdiction archive retrieval across legacy ERP backups."
      ).valid
    ).toBe(true);
  });
});

describe("Statutory tax retention and expiry rules", () => {
  it("protects active tax invoices under Art. 17(3)(b) even on erasure requests", () => {
    const decision = classifyRecordRetention(
      {
        category: "tax_invoice_ledger",
        recordDate: "2024-04-12",
        requestType: "ART_17_ERASURE",
        hasThirdPartyPii: false,
      },
      { ...DEFAULT_POLICY, taxRetentionYears: 7 },
      "2026-12-16"
    );
    expect(decision.verdict).toBe("RETAIN_STATUTORY_TAX");
    expect(decision.legalBasis).toBe("GDPR Art. 17(3)(b)");
    expect(decision.isStatutoryHold).toBe(true);
  });

  it("transitions expired tax invoices to ELIGIBLE_FOR_ERASURE when window passes", () => {
    const decision5y = classifyRecordRetention(
      {
        category: "tax_invoice_ledger",
        recordDate: "2020-03-11",
        requestType: "ART_17_ERASURE",
        hasThirdPartyPii: false,
      },
      { ...DEFAULT_POLICY, taxRetentionYears: 5 },
      "2026-12-16"
    );
    expect(decision5y.verdict).toBe("ELIGIBLE_FOR_ERASURE");

    const decision7y = classifyRecordRetention(
      {
        category: "tax_invoice_ledger",
        recordDate: "2020-03-11",
        requestType: "ART_17_ERASURE",
        hasThirdPartyPii: false,
      },
      { ...DEFAULT_POLICY, taxRetentionYears: 7 },
      "2026-12-16"
    );
    expect(decision7y.verdict).toBe("RETAIN_STATUTORY_TAX");
  });
});

describe("Third-party PII scrubber and zero-leak assertion", () => {
  it("preserves Data Subject identifiers and redacts third-party emails, phones, IBANs, and names", () => {
    const sample =
      "Customer: Elena Ionescu (elena.ionescu@nordicmail.eu, +40 721 550 112) discussed IBAN RO49AAAA1B31007593840000. Agent: Andrei Popa (andrei.popa@northwind-support.eu, +40 744 999 111) CC finance@northwind-support.eu with refund IBAN DE89370400440532013000.";

    const res = scrubThirdPartyPii(sample, {
      name: "Elena Ionescu",
      email: "elena.ionescu@nordicmail.eu",
      phone: "+40 721 550 112",
      iban: "RO49AAAA1B31007593840000",
    });

    expect(res.scrubbedText).toContain("elena.ionescu@nordicmail.eu");
    expect(res.scrubbedText).toContain("+40 721 550 112");
    expect(res.scrubbedText).toContain("RO49AAAA1B31007593840000");

    expect(res.scrubbedText).not.toContain("andrei.popa@northwind-support.eu");
    expect(res.scrubbedText).not.toContain("finance@northwind-support.eu");
    expect(res.scrubbedText).not.toContain("+40 744 999 111");
    expect(res.scrubbedText).not.toContain("DE89370400440532013000");
    expect(res.scrubbedText).not.toContain("Andrei Popa");

    const leakCheck = verifyZeroThirdPartyLeaks(
      res.scrubbedText,
      res.foreignValuesFound,
      {
        name: "Elena Ionescu",
        email: "elena.ionescu@nordicmail.eu",
        phone: "+40 721 550 112",
        iban: "RO49AAAA1B31007593840000",
      }
    );
    expect(leakCheck.verifiedZeroLeaks).toBe(true);
    expect(leakCheck.leakedIndicators).toEqual([]);
  });

  it("detects unredacted foreign PII during zero-leak check", () => {
    const check = verifyZeroThirdPartyLeaks(
      "Leaked message from agent@company.eu",
      ["agent@company.eu"],
      {
        name: "Elena Ionescu",
        email: "elena.ionescu@nordicmail.eu",
      }
    );
    expect(check.verifiedZeroLeaks).toBe(false);
    expect(check.leakedIndicators).toContain("agent@company.eu");
  });
});

describe("Cross-source discovery and seed case integrity", () => {
  it("parses RFC-4180 CSV with BOM and quoted commas", () => {
    const csv = `\uFEFFid,name,note\r\n1,"Ionescu, Elena","Requested ""Art. 15"", full copy"\r\n`;
    const rows = parseCsvRecords(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Ionescu, Elena");
    expect(rows[0].note).toBe('Requested "Art. 15", full copy');
  });

  it("chains customerId from CRM into Billing CSV rows that omit email", () => {
    const output = discoverSubjectRecords(
      { name: "Elena Ionescu", email: "elena.ionescu@nordicmail.eu" },
      [
        {
          id: "crm",
          name: "crm.csv",
          systemType: "CRM",
          format: "csv",
          rawContent: "customer_id,email,created_at\ncust_x1,elena.ionescu@nordicmail.eu,2024-01-01",
          charCount: 80,
          uploadedAt: "2026-12-01T00:00:00Z",
        },
        {
          id: "bill",
          name: "billing.csv",
          systemType: "BILLING",
          format: "csv",
          rawContent: "invoice_number,customer_id,invoice_date\nINV-01,cust_x1,2025-05-01",
          charCount: 70,
          uploadedAt: "2026-12-01T00:00:00Z",
        },
      ],
      "HYBRID_ACCESS_ERASURE",
      DEFAULT_POLICY,
      "2026-12-16"
    );

    expect(output.records).toHaveLength(2);
    expect(output.summary.taxRetentionCount).toBe(1);
    expect(output.discoveredCustomerIds).toContain("cust_x1");
  });

  it("produces 14 records, 3 tax retentions, and zero foreign leaks on Elena Ionescu seed case", () => {
    const ws = createSeedWorkspace();
    const elena = ws.requests.find((r) => r.referenceCode === "DSAR-2026-041");
    expect(elena).toBeDefined();
    expect(elena!.records).toHaveLength(14);
    expect(elena!.redactionSummary.taxRetentionCount).toBe(3);
    expect(elena!.redactionSummary.verifiedZeroLeaks).toBe(true);

    const emailSpans = elena!.records.flatMap((r) =>
      r.redactionSpans.filter((s) => s.piiType === "email")
    );
    expect(emailSpans).toHaveLength(5);
  });
});
