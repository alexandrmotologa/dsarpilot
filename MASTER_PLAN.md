# `dsarpilot`: Architecture, Engineering and Vercel Deployment Master Plan

> GDPR Art. 15 / Art. 17 Data Subject Access & Erasure autopilot, statutory retention guard, third-party PII redactor, and 30-day SLA tracker.
> Target positioning: Applied AI Engineer, Privacy & Legal-Tech Automation Architect, Full-Stack Security Engineer.
> Ecosystem synergy: Handles **end-user/employee GDPR data subject requests (DSARs)** with 0% overlap against [vendorintake](https://github.com/alexandrmotologa/vendorintake) (pre-purchase supplier DPA audits) and [maskforge](https://github.com/alexandrmotologa/maskforge) (raw developer masking utility).

## 1. Executive Summary and Strategic Positioning

### 1.1 Real-World Business Problem
Whenever a customer or former employee emails *"Export everything you hold on me (GDPR Art. 15)"* or *"Delete all my personal data (Art. 17)"*, companies face a strict **30-calendar-day legal SLA** (GDPR Art. 12(3)). Manual execution causes costly compliance failures:
1. **Unintended third-party PII leaks:** Exporting raw Slack/Zendesk support threads to satisfy an Art. 15 access request accidentally leaks other customers' or internal support agents' emails, phone numbers, and names.
2. **Illegal over-deletion of tax records:** Blindly deleting every database row referencing a user destroys invoices and statutory payroll/accounting records that national fiscal law requires keeping for 5 to 7 years (`Art. 17(3)(b)` legal obligation exemption).
3. **Missed 30-day statutory deadlines:** Tracking identity verification, data discovery across multiple exported system dumps, exception justifications, and final proof of completion in spreadsheets frequently breaches legal SLAs.

### 1.2 Ecosystem Positioning (0% Overlap)
Comparison against companion public repositories confirms zero functional overlap with `dsarpilot`:
- [vendorintake](https://github.com/alexandrmotologa/vendorintake): Pre-purchase SaaS and AI vendor governance console (DPA clause checks, Shadow-AI overlap detection, and InfoSec/DPO/Budget procurement sign-offs).
- [maskforge](https://github.com/alexandrmotologa/maskforge): Streaming production database anonymizer and PII masker for PostgreSQL and MySQL (Go engine + React).
- [privacymesh](https://github.com/alexandrmotologa/privacymesh): On-device Android network firewall, tracker blocker, and application telemetry auditor (Kotlin and Jetpack Compose).
- [hr-autopilot](https://github.com/alexandrmotologa/hr-autopilot): HR operations cockpit for hiring, leave overlap analysis, and employee offboarding.
- [auditforge](https://github.com/alexandrmotologa/auditforge): Self-hosted append-only cryptographic audit ledger using Blake3 Merkle DAGs and Ed25519 signatures.
- `dsarpilot` (this project): Automates **end-to-end GDPR DSAR fulfillment operations** for end-users and former employees. It ingests multi-system data exports (`CRM CSV`, `Support Threads TXT/JSON`, `Billing Invoices CSV`), resolves cross-source subject identifiers deterministically, separates records into **Erasable / Exportable** vs. **Mandatory Statutory Retention** (tax/payroll/legal defense with retention expiry checks), scrubs unrelated third-party PII from Art. 15 export bundles before download, enforces a 30-day statutory SLA timer with Art. 12(3) extension rules, and gates fulfillment on identity verification and DPO sign-off.

### 1.3 Portfolio, GitHub and LinkedIn Positioning
- GitHub metadata coupling (12 topics across 4 dimensions):
  - Primary Domain: `gdpr-automation`, `privacy-tech`, `dsar-fulfillment`, `legal-ops`
  - Protocols / Formats: `json-bundle`, `csv-ingestion`, `pdf-export`
  - Engineering Patterns: `pii-redaction`, `deterministic-policy-engine`, `human-in-the-loop`
  - Stack / Category: `nextjs`, `typescript`, `supabase`
- 90-second demo hook: Receive a live GDPR Art. 15 + Art. 17 hybrid request alongside CRM, Support Thread, and Invoice exports (`JSON/CSV/TXT`), watch `dsarpilot` discover **14 matching records**, automatically protect **3 tax invoices under 7-year statutory retention** (never wiping them!), redact **5 third-party customer/staff emails** inside the exported support transcript, and generate a clean DPO-signed Art. 15 response packet + Art. 17 erasure audit certificate within the 30-day SLA countdown.

## 2. System Architecture

```
+-----------------------------------------------------------------------+
|       DSAR Intake (Art. 15 Access / Art. 17 Erasure + System Exports) |
|   Subject Email / IDs, Verification Gate  +  CRM / Support / Billing  |
+-----------------------------------------------------------------------+
                                   |
                                   v
+-----------------------------------------------------------------------+
|       Deterministic Discovery, Retention Policy & PII Redactor        |
|                                                                       |
|  +-----------------------------+     +-----------------------------+  |
|  | Cross-Source Record Matcher |---->| Legal Exception Classifier  |  |
|  | - Email, phone, customerId, |     | - Accounting/Tax -> RETAIN  |  |
|  |   IBAN/taxId discovery      |     | - Active Dispute -> HOLD    |  |
|  | - Highlighted span offsets  |     | - Marketing/Logs -> ERASE   |  |
|  +-----------------------------+     +-----------------------------+  |
|                                                    |                  |
|                                                    v                  |
|  +-----------------------------------------------------------------+  |
|  |     Third-Party PII Scrubber & Dual AI DPO Response Drafter     |  |
|  |  - Preserves Data Subject fields, scrubs non-subject emails/    |  |
|  |    phones/IBANs in Art. 15 threads before export                |  |
|  |  - Gemini Server / BYOK + deterministic GDPR Art. 12-17 letter  |  |
|  +-----------------------------------------------------------------+  |
+-------------------------------------|---------------------------------+
                                      |
             +------------------------+------------------------+
             v                                                 v
+-------------------------------+         +-----------------------------+
|  Supabase Postgres + Outbox   |         |  DPO Sign-Off & Deliverables|
|  - Isolated dsarpilot_*       |         |  - Redacted Art. 15 Bundle  |
|    tables with RLS enabled    |         |  - Art. 17 Erasure Cert A4  |
|  - 30-Day SLA + Audit Log     |         |  - System Purge Execution   |
+-------------------------------+         +-----------------------------+
```

## 3. Mathematical, Algorithmic and Domain Rules

### 3.1 30-Day Statutory SLA & Identity Verification Gate
- Upon intake date $T_0$, statutory deadline is $T_{\text{due}} = T_0 + 30\text{ calendar days}$ (optional documented complex-request Art. 12(3) extension of `+60 days` only with explicit DPO justification of at least 20 characters).
- **SLA States:** `ON_TRACK (>10d remaining)`, `DUE_SOON (<=10d)`, `CRITICAL (<=3d)`, `OVERDUE (<0d)`, `COMPLETED`.
- **Identity Verification Gate:** No data export (`Art. 15`), erasure batch execution (`Art. 17`), or final DPO sign-off can finalize while `identityVerified === false` (prevents social-engineering data theft via spoofed DSAR emails).

### 3.2 Deterministic Discovery, Retention Classification & Third-Party PII Scrubbing
- **Cross-Source Identifier Chaining:** Discovery first scans uploaded CRM, Billing, and Support exports for the subject email (case-insensitive), normalized phone digits, IBAN (whitespace-stripped), and `customerId`. Secondary identifiers found in CRM (such as `customerId` or `taxId`) propagate into Billing and Support scans so invoices referencing only `customerId` are never missed.
- **CSV / JSON / TXT Resilience:** CSV parser handles UTF-8 BOM, CRLF endings, quoted fields with embedded commas, and malformed rows cleanly; JSON parser handles top-level arrays or nested keys (`records`, `items`, `messages`, `invoices`); TXT/MD parser segments conversational turns and logs line-level match spans.
- Every discovered record $R$ across uploaded system dumps (`CRM`, `Support`, `Billing`, `Telemetry`) evaluates against deterministic legal retention rules:
  - `tax_invoice_ledger` / `statutory_payroll`: Evaluated against the configured statutory retention period (5-year or 7-year accounting schedule). If the record age is within the retention window (`recordDate + retentionYears > evaluationDate`), it is labeled **`RETAIN_STATUTORY_TAX`** (`Art. 17(3)(b)`), excluded from Art. 17 purge lists even when the user requests full deletion, and included in Art. 15 Access disclosure. Once the statutory window expires, it transitions to **`ELIGIBLE_FOR_ERASURE`**.
  - `active_legal_hold` / `open_chargeback`: Labeled **`RETAIN_LEGAL_DEFENSE`** (`Art. 17(3)(e)`) and excluded from Art. 17 purge while open.
  - `marketing_profile` / `analytics_events` / `support_chat`: Labeled **`ELIGIBLE_FOR_ERASURE`** (or **`EXPORT_WITH_REDACTION`** when Art. 15 disclosure applies to shared transcripts).
- **Third-Party Redaction Pass (for Art. 15 exports):**
  - Tokenizes all emails, phone numbers, IBANs, tax IDs, and explicitly tagged non-subject user/agent names inside shared support transcripts.
  - Any identifier matching the **requesting Data Subject** stays intact (`preserveSubjectIdentifiers`); every other person's PII is deterministically replaced with stable per-value tokens (`[REDACTED_THIRD_PARTY_EMAIL_1]`, `[REDACTED_THIRD_PARTY_PHONE_1]`, `[REDACTED_THIRD_PARTY_IBAN_1]`, `[REDACTED_THIRD_PARTY_NAME_1]`) alongside character span offsets `[start, end]`.
  - Runs an automated zero-leak assertion (`verifyZeroThirdPartyLeaks`) before bundle download, confirming **zero foreign emails, phones, or IBANs leak** in the final downloadable Art. 15 packet.

### 3.3 Security and Validation Guardrails
- System export uploads capped at `4 MB` (`JSON/CSV/TXT/MD`), up to `25,000` characters per transcript source and `500` records per dump; RFC-4180 CSV formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) on compliance register exports.
- Per-IP rate limiting via Supabase (`dsarpilot_rate_limits`: 5 AI legal-response drafts per 2 minutes, 25/day per hashed IP, 120/day global cap) with instant deterministic GDPR Art. 12-17 response template fallback.
- Anti-SSRF guard on outbound Slack `#privacy-dpo` / Webhook notifications, validating URL scheme (`https:` or public `http:`) and blocking loopback, link-local, and RFC-1918 private addresses both syntactically and after DNS lookup.

## 4. Core Workflows, Human Gates and UI Routes

1. `/` (**Privacy & DSAR Command Center**):
   - Live KPI cards: Open Requests, 30-Day SLA Critical/Due Soon, Third-Party PII Tokens Scrubbed, Statutory Retention Overrides Active.
   - Autopilot vs. Human Matrix + Audit Trail & Outbox (`#privacy-dpo`, citizen response draft preview, Webhook POST).
2. `/requests` (**DSAR Discovery, Retention & Redaction Workbench**):
   - Submit new Art. 15 / Art. 17 / Hybrid request (`CSV/JSON/TXT` system dump upload or realistic multi-system seed case).
   - Interactive split view showing discovered records grouped by action (**Erase**, **Retain Under Tax Law**, **Export With Redaction**), side-by-side **Before vs. After Third-Party Scrubbing Diff** on support threads, and **DPO Sign-Off Gate**.
3. `/deliverables` (**Redacted Art. 15 Bundle, Art. 17 Erasure Certificate & Response Letter**):
   - Inspect/download scrubbed JSON Data Subject Package (`zero` leaked third-party PII confirmed), customizable GDPR response letter explaining any `Art. 17(3)(b)` tax retentions, and A4 Printable Certificate of Completion (`.txt` / `.md` / Print A4).
4. `/retention` (**Statutory Retention Rules, SLA Thresholds & Exports**):
   - Configure retention schedules (e.g., Moldova/EU 5-year vs. 7-year accounting retention), redaction patterns, and export the DPO compliance register as RFC-4180 CSV.

## 5. UX, Visual Design Identity, Accessibility and Persistence

### 5.1 Differentiated Visual Identity & Layout Architecture (Anti-Template Rule)
To stand apart visually across the portfolio (never sharing a generic KPI-plus-table template):
- **Design Genre & Palette:** *Legal Cleanroom & Redaction Vault* on warm parchment (`#FAFAF9`) with Deep Midnight Ink (`#1E293B`), Redaction Highlight (`#991B1B` / `#FEE2E2` masked PII blocks), and Statutory Seal Green (`#15803D`).
- **Typography Pairing:** `Source Serif 4` for formal GDPR Art. 15/17 response letters and legal citations, `Inter` for workflow controls, and `JetBrains Mono` (`tabular-nums`) for redacted PII tokens and 30-day countdown timers.
- **Distinct Home (`/`) Architecture:** Designed as an **Inbox-First 30-Day SLA Queue + Live Retention/Redaction Verdict Strip**, immediately showing how many records are *Erased* vs. *Legally Retained (Tax)* vs. *Third-Party Scrubbed*.

### 5.2 Accessibility, UI Standards & Persistence
- **Product UI:** Clean English-only Legal/Privacy SaaS UI (`EN`), `tabular-nums` on SLA countdowns, retention years, and record counts, `white-space: nowrap; flex-shrink: 0` on all buttons, SLA badges, and classification tags.
- **Responsive & WCAG 2.1 AA:** Verified across `320px` to `1920px` with zero horizontal overflow; Escape/backdrop close on modals; visible focus indicators.
- **Supabase Persistence:** Isolated `dsarpilot_*` tables in Supabase Postgres with RLS + per-session workspace scoping and `localStorage` fallback.

## 6. Directory Structure

```text
dsarpilot/
├── src/
│   ├── app/
│   │   ├── page.tsx                         # Privacy & DSAR Command Center
│   │   ├── requests/page.tsx                # Discovery, Retention Exceptions & Redaction Diff
│   │   ├── deliverables/page.tsx            # Art. 15 Bundle, Art. 17 Certificate & DPO Sign-Off
│   │   ├── retention/page.tsx               # Statutory Retention Schedule & CSV Export
│   │   └── api/
│   │       ├── health/route.ts
│   │       ├── workspace/route.ts
│   │       ├── webhooks/dispatch/route.ts
│   │       └── ai/
│   │           └── draft-response/route.ts
│   ├── components/
│   │   ├── layout/                          # AppShell, SettingsModal
│   │   └── shared/                          # HitlBadge, ActionLoader, RedactionDiff, AuditOutbox
│   └── lib/
│       ├── ai/                              # client.ts, fallback.ts, rate-limit.ts
│       ├── domain/                          # discovery.ts, retention.ts, redactor.ts, sla.ts
│       ├── data/seed.ts                     # Realistic CRM + Support Thread + Billing Invoice dumps
│       ├── storage/                         # types.ts, supabase-server.ts, local-store.ts, store.tsx
│       └── utils/                           # download.ts, security.ts
├── docs/
│   ├── ARCHITECTURE.md
│   ├── GDPR_WORKFLOW.md
│   ├── supabase_schema.sql
│   └── images/
├── tests/                                   # Vitest SLA, tax retention, PII scrubber & zero-leak tests
├── .env.example
├── LICENSE
├── package.json
├── README.md
└── MASTER_PLAN.md
```

## 7. Implementation and Verification Roadmap

1. **Phase 1: Discovery, Retention Classifier & Zero-Leak PII Redactor (`src/lib/domain/`, `tests/`)**
   - Build cross-source matching, mandatory `Art. 17(3)(b)` retention guards, deterministic third-party PII scrubber, and 30-day SLA math with full Vitest coverage.
2. **Phase 2: DPO Response Drafting API, Rate Limits & Persistence (`src/lib/ai/`, `src/lib/storage/`, `src/app/api/`)**
   - Implement `/api/ai/draft-response` with Zod validation and deterministic template fallback, anti-SSRF webhooks, and isolated `dsarpilot_*` Supabase tables.
3. **Phase 3: UI Workbench, Redaction Diff & Certificates (`src/app/`, `src/components/`)**
   - Build all 4 routes with `ActionLoader`, toast feedback, before/after PII redaction viewer, scrubbed Art. 15 JSON download, and A4 Erasure Certificate.
4. **Phase 4: Audit, Accessibility, Media & Deployment**
   - Pass `vitest run`, `tsc --noEmit`, `eslint .`, `next build`, Playwright 6-viewport audit, `accesslumens` (`0` Critical/Serious), and live Vercel deploy.
