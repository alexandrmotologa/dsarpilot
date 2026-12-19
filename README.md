<p align="center">
  <img src="docs/images/logo.png?raw=true" alt="dsarpilot Sentinel Lynx Logo" width="130" style="border-radius: 24px;" />
</p>

<h1 align="center">dsarpilot</h1>

<p align="center">
  GDPR Art. 15 and Art. 17 Data Subject Access and Erasure fulfillment workspace with statutory tax retention guards, third-party PII scrubbing, and 30-day SLA tracking.
</p>

<p align="center">
  <a href="https://dsarpilot.vercel.app">Live App</a> &bull;
  <a href="docs/ARCHITECTURE.md">Architecture</a> &bull;
  <a href="docs/GDPR_WORKFLOW.md">GDPR Workflow</a> &bull;
  <a href="docs/supabase_schema.sql">Supabase Schema</a> &bull;
  <a href="LICENSE">MIT License</a>
</p>

<p align="center">
  <img src="docs/images/dsarpilot_demo.gif?raw=true" alt="dsarpilot live workflow demo" width="840" />
</p>

## Problem and purpose

When a customer or former employee submits a GDPR Art. 15 access request or an Art. 17 erasure request, teams have 30 calendar days under Art. 12(3) to respond. Manual handling across spreadsheets and raw system exports creates three compliance risks:

1. Exporting raw support tickets under Art. 15 leaks other customers' or support agents' emails, phone numbers, and bank identifiers.
2. Blindly deleting every record tied to a user removes invoices and payroll entries that national fiscal law requires keeping for 5 to 7 years under Art. 17(3)(b).
3. Tracking identity verification, system discovery, statutory exemptions, and DPO approvals in ad-hoc documents leads to missed deadlines.

`dsarpilot` ingests multi-system data exports (`CRM CSV`, `Support Threads TXT/JSON`, `Billing Invoices CSV`, `Telemetry JSON`), resolves subject records across sources with strict token-boundary matching, separates records into erasable vs. legally retained, scrubs unrelated third-party PII from Art. 15 transcripts, and gates final delivery on identity verification and DPO sign-off.

## Ecosystem positioning (0% overlap)

Within the companion repository suite, `dsarpilot` operates strictly on end-user and employee GDPR Data Subject Requests:

- [vendorintake](https://github.com/alexandrmotologa/vendorintake): Audits third-party SaaS and AI vendors prior to procurement (DPA clauses, Shadow-AI overlap, InfoSec/DPO/Budget sign-off).
- [maskforge](https://github.com/alexandrmotologa/maskforge): Streams and masks PostgreSQL and MySQL database dumps for engineering test environments.
- [privacymesh](https://github.com/alexandrmotologa/privacymesh): Runs on-device Android network filtering and telemetry auditing.
- [hr-autopilot](https://github.com/alexandrmotologa/hr-autopilot): Manages employee onboarding, leave overlap, and offboarding schedules.
- [auditforge](https://github.com/alexandrmotologa/auditforge): Stores tamper-evident append-only cryptographic audit logs using Blake3 Merkle DAGs.
- `dsarpilot`: Automates post-collection GDPR Art. 15 access bundling, Art. 17 erasure scoping with statutory tax retention overrides, third-party PII redaction diffs, and 30-day DPO fulfillment workflows.

## Core capabilities

- **30-day SLA inbox and verdict strip (`/`)**: Prioritizes requests by remaining calendar days (`On Track`, `Due Soon`, `Critical`, `Overdue`), shows identity verification status, supports documented Art. 12(3) `+60` day extensions, and summarizes record counts across Eligible for Erasure, Statutory Retention Guard, and Third-Party PII Scrubbed.
- **Cross-source discovery and redaction workbench (`/requests`)**: Parses uploaded `CSV`, `JSON`, and `TXT/MD` dumps up to 4 MB, chains secondary identifiers (`customerId` matched with strict token boundaries) from CRM into Billing and Support scans, supports European `DD.MM.YYYY` and ISO `YYYY-MM-DD` dates, evaluates retention expiry windows (`5` or `7` years), renders side-by-side Before vs. After third-party PII redaction diffs, allows attaching additional system exports to open cases, and enforces identity verification plus DPO sign-off gates.
- **Art. 15 bundle, Art. 17 certificate, and GDPR response letter (`/deliverables`)**: Runs an independent zero-leak scan confirming zero foreign emails, IBANs, or phone numbers remain before Art. 15 JSON download, drafts formal GDPR Art. 12-17 response letters in `Source Serif 4` via Gemini, OpenAI, Anthropic, BYOK, or deterministic template fallback, and prints A4 erasure audit certificates.
- **Statutory retention schedules and CSV register (`/retention`)**: Configures jurisdiction retention periods (`5` or `7` years), validates SLA alert thresholds (`critical < due soon`), controls redaction settings, and exports RFC-4180 compliance registers with CSV formula-injection escaping.

## Screenshots

| 30-Day SLA Inbox & Verdict Strip | Discovery & Third-Party PII Diff |
| :---: | :---: |
| <img src="docs/images/dsarpilot-1.png?raw=true" alt="dsarpilot 30-Day GDPR DSAR Inbox" width="420" /> | <img src="docs/images/dsarpilot-2.png?raw=true" alt="dsarpilot Redaction Diff Workbench" width="420" /> |

| Art. 15 Packet & A4 Erasure Certificate | Responsive Mobile SLA Inbox |
| :---: | :---: |
| <img src="docs/images/dsarpilot-3.png?raw=true" alt="dsarpilot Deliverables and GDPR Letter" width="420" /> | <img src="docs/images/dsarpilot-4.png?raw=true" alt="dsarpilot Mobile Layout" width="220" /> |

## Tech stack

- **Framework**: Next.js 16 (App Router), React 19, TypeScript
- **Styling**: Tailwind CSS v4 (`Source Serif 4` for GDPR response letters, `Inter` for controls, `JetBrains Mono` for redacted tokens and SLA timers)
- **Persistence**: Supabase Postgres (`dsarpilot_*` isolated tables with RLS header verification and upsert-first persistence) with automatic local workspace fallback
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

All discovery, statutory retention classification, third-party PII scrubbing, SLA tracking, and deterministic GDPR response letter generation run without external keys. Add `SUPABASE_URL`, `SUPABASE_API_KEY`, and `DSARPILOT_SERVER_DB_SECRET` for shared Postgres persistence, and optionally add `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY` for LLM-assisted letter drafting.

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
