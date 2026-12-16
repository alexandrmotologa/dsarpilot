# Architecture overview

## System layers

`dsarpilot` separates deterministic compliance logic from AI drafting and database persistence so every legal decision remains auditable and reproducible offline.

```text
+-----------------------------------------------------------------------+
|  UI Routes (Next.js App Router, React 19, Tailwind v4)                |
|  / (SLA Inbox) | /requests (Workbench) | /deliverables | /retention   |
+-----------------------------------------------------------------------+
                                   |
                                   v
+-----------------------------------------------------------------------+
|  Deterministic Domain Engine (src/lib/domain/)                        |
|  - discovery.ts : CSV/JSON/TXT parser + token-bounded ID chaining     |
|  - retention.ts : Art. 17(3)(b) tax & Art. 17(3)(e) legal hold rules  |
|  - redactor.ts  : Subject-preserving 3rd-party PII scrubber + proof   |
|  - sla.ts       : 30-day calendar SLA + Art. 12(3) +60d extension     |
+-----------------------------------------------------------------------+
          |                                            |
          v                                            v
+-----------------------------------+    +------------------------------+
|  API & Guardrails (src/app/api/)  |    |  Persistence (src/lib/storage|
|  - /api/ai/draft-response         |    |  - Supabase Postgres RLS     |
|    Zod + rate limit + fallback    |    |  - dsarpilot_* upsert-first  |
|  - /api/webhooks/dispatch         |    |  - localStorage fallback     |
|    Anti-SSRF URL & DNS guard      |    |                              |
+-----------------------------------+    +------------------------------+
```

## Deterministic domain guarantees

1. **Token-bounded identifier chaining**: `discoverSubjectRecords` first identifies primary matches on the subject email, phone (comparing significant trailing digits to handle local `0` trunk prefixes), IBAN, or `customerId`. Secondary `customerId` values discovered in CRM rows propagate to Billing and Support exports using strict token boundaries so `cust_1` never matches `cust_10`.
2. **Retention window expiry**: Each `tax_invoice_ledger` or `statutory_payroll` record parses ISO (`YYYY-MM-DD`) and European (`DD.MM.YYYY` / `DD/MM/YYYY`) dates, then compares `recordDate + retentionYears` against the evaluation timestamp. Active fiscal windows evaluate to `RETAIN_STATUTORY_TAX`; expired fiscal records transition to `ELIGIBLE_FOR_ERASURE`.
3. **Zero-leak redaction assertion**: `scrubThirdPartyPii` preserves every identifier belonging to the requesting Data Subject while replacing foreign emails, phone numbers, IBANs, tax IDs, and Unicode tagged third-party names with indexed tokens. `verifyZeroThirdPartyLeaks` scans the compiled Art. 15 payload independently for any residual foreign email, IBAN, or phone number before export download is allowed.
4. **Resilient persistence**: `saveWorkspaceToSupabase` uses `upsert` (`resolution=merge-duplicates`) before deleting removed child IDs so transient write failures never drop existing records.

## Security controls

- Upload limits: 4 MB per system export file, 25,000 characters per transcript source, 500 records per dump.
- Strict Zod workspace schema validation on `PUT /api/workspace`, enforcing `criticalThresholdDays < dueSoonThresholdDays`.
- Rate limiting: `dsarpilot_rate_limits` enforces 5 AI draft requests per 2 minutes, 25 per day per hashed IP, and 120 per day globally, falling back immediately to the deterministic GDPR letter builder when limits or missing keys apply.
- Anti-SSRF webhook validation: Outbound notifications validate URL schemes and block loopback, link-local, and RFC-1918 private addresses both syntactically and after DNS lookup.
- CSV injection neutralization: Compliance register exports prefix cells starting with `=`, `+`, `-`, `@`, tab, or carriage return with a single quote.
