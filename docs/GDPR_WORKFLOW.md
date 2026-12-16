# GDPR workflow and policy rules

## Request lifecycle

1. **Intake and SLA clock**: Every request starts on intake date `T0` with a 30-calendar-day statutory deadline (`T0 + 30 days`) per GDPR Art. 12(3). Complex requests can receive a single `+60 day` extension only when a DPO justification of at least 20 characters is recorded.
2. **Identity verification gate**: Art. 15 export downloads, Art. 17 purge execution, and DPO completion remain locked while `identityVerified` is `false`.
3. **Cross-source discovery**: CRM, Billing, Support, and Telemetry exports are parsed into typed records with matched identifiers. Additional exports can be attached to any open request in `/requests` to re-run discovery without duplicating the case.
4. **Retention classification**:
   - `RETAIN_STATUTORY_TAX` (GDPR Art. 17(3)(b)): Active tax invoices and statutory payroll records within the configured 5-year or 7-year accounting retention window. Excluded from Art. 17 deletion, disclosed in Art. 15 access packets.
   - `RETAIN_LEGAL_DEFENSE` (GDPR Art. 17(3)(e)): Active legal holds and open chargeback disputes. Excluded from Art. 17 deletion while open.
   - `ELIGIBLE_FOR_ERASURE`: Marketing profiles, newsletter records, telemetry logs, expired fiscal records, and support transcripts without open legal holds.
   - `EXPORT_WITH_REDACTION`: Shared transcripts included in Art. 15 access responses after third-party PII scrubbing. In `HYBRID_ACCESS_ERASURE` requests, these transcripts are also marked purged once DPO sign-off seals the case.
5. **Third-party PII scrubbing**: Non-subject emails, phone numbers, IBANs, tax IDs, and Unicode tagged third-party names are replaced with stable indexed tokens (`[REDACTED_THIRD_PARTY_EMAIL_1]`, `[REDACTED_THIRD_PARTY_PHONE_1]`, etc.) while keeping the Data Subject's own identifiers intact.
6. **DPO sign-off and delivery**: Once identity is verified and zero-leak verification passes, the DPO approves completion, downloads the Art. 15 JSON package (when Art. 15 access is part of the request scope), prints or saves the Art. 17 Erasure Audit Certificate, and dispatches the citizen response letter and outbox notification.
