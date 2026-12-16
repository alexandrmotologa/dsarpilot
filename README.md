# dsarpilot

GDPR Art. 15 and Art. 17 Data Subject Access and Erasure fulfillment workspace with statutory tax retention guards, third-party PII scrubbing, and 30-day SLA tracking.

## Problem and purpose

When a customer or former employee submits a GDPR Art. 15 access request or an Art. 17 erasure request, teams have 30 calendar days under Art. 12(3) to respond. Manual handling across spreadsheets and raw system exports introduces three operational risks:

1. Exporting raw support tickets under Art. 15 leaks other customers' or support agents' emails, phone numbers, and bank identifiers.
2. Blindly deleting every record tied to a user removes invoices and payroll entries that national fiscal law requires keeping for 5 to 7 years under Art. 17(3)(b).
3. Tracking identity verification, system discovery, statutory exemptions, and DPO approvals in ad-hoc documents causes missed legal deadlines.

`dsarpilot` ingests multi-system data exports (`CRM CSV`, `Support Threads TXT/JSON`, `Billing Invoices CSV`), matches subject records across sources, classifies each record into erasable vs. legally retained, scrubs unrelated third-party PII from Art. 15 transcripts, and gates final delivery on identity verification and DPO sign-off.

## Ecosystem positioning (0% overlap)

Within the `B:\workgit` suite, `dsarpilot` operates strictly on end-user and employee GDPR Data Subject Requests:

- `vendorintake`: Audits third-party SaaS and AI vendors prior to procurement (DPA clauses, Shadow-AI overlap, InfoSec/DPO/Budget sign-off).
- `maskforge`: Streams and masks PostgreSQL and MySQL database dumps for engineering test environments.
- `privacymesh`: Runs on-device Android network filtering and telemetry auditing.
- `hr-autopilot`: Manages employee onboarding, leave overlap, and offboarding schedules.
- `auditforge`: Stores tamper-evident append-only cryptographic audit logs using Blake3 Merkle DAGs.
- `dsarpilot`: Automates post-collection GDPR Art. 15 access bundling, Art. 17 erasure scoping with statutory tax retention overrides, third-party PII redaction diffs, and 30-day DPO fulfillment workflows.

## Core capabilities

- **30-day SLA inbox and verdict strip (`/`)**: Prioritizes requests by remaining calendar days (`On Track`, `Due Soon`, `Critical`, `Overdue`), shows identity verification status, and breaks down record counts across Erasable, Statutory Tax Retention, and Third-Party PII Scrubbed.
- **Cross-source discovery and redaction workbench (`/requests`)**: Parses uploaded `CSV`, `JSON`, and `TXT/MD` dumps up to 4 MB, chains secondary identifiers (`customerId`, normalized phone, IBAN) discovered in CRM into Billing and Support scans, evaluates retention expiry windows (`5-year` or `7-year`), renders side-by-side Before vs. After third-party PII redaction diffs, and enforces identity verification plus DPO sign-off gates.
- **Art. 15 bundle, Art. 17 certificate, and GDPR response letter (`/deliverables`)**: Runs a zero-leak verification pass confirming zero foreign PII remains before Art. 15 JSON bundle download, drafts formal GDPR Art. 12-17 response letters via Gemini, OpenAI, Anthropic, BYOK, or deterministic fallback, and renders printable A4 erasure audit certificates.
- **Statutory retention schedules and CSV register (`/retention`)**: Configures jurisdiction retention periods (`5` or `7` years), SLA alert thresholds, redaction token prefixes, and exports RFC-4180 compliance registers with CSV formula-injection escaping.

## Tech stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript
- **Styling**: Tailwind CSS v4 (`Source Serif 4` for GDPR response letters, `Inter` for controls, `JetBrains Mono` for redacted tokens and SLA timers)
- **Persistence**: Supabase Postgres (`dsarpilot_*` isolated tables with RLS header verification) with automatic local workspace fallback
- **Validation and testing**: Zod schemas, Vitest unit and domain tests, ESLint, TypeScript typecheck

## Local setup

1. Install dependencies:

```bash
npm install
```

2. Copy `.env.example` to `.env.local` and configure optional environment variables:

```bash
cp .env.example .env.local
```

All discovery, statutory retention classification, third-party PII scrubbing, SLA tracking, and deterministic GDPR response letter generation run with zero external keys configured. Add `SUPABASE_URL`, `SUPABASE_API_KEY`, and `DSARPILOT_SERVER_DB_SECRET` for shared Postgres persistence, and optionally add `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY` for LLM-assisted letter drafting.

3. Run checks and development server:

```bash
npm test
npm run typecheck
npm run lint
npm run dev
```

## Documentation

- [Architecture overview](docs/ARCHITECTURE.md)
- [GDPR workflow and policy rules](docs/GDPR_WORKFLOW.md)
- [Supabase Postgres schema](docs/supabase_schema.sql)

## License

MIT. See [LICENSE](LICENSE).
