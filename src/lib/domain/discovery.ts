import { classifyRecordRetention } from "@/lib/domain/retention";
import {
  normalizeDigits,
  normalizeEmail,
  normalizeIban,
  scrubThirdPartyPii,
  verifyZeroThirdPartyLeaks,
  type SubjectIdentifiers,
} from "@/lib/domain/redactor";
import type {
  DiscoveredRecord,
  DsarRequestType,
  RecordCategory,
  RedactionSummary,
  RetentionPolicyConfig,
  SystemDumpSource,
  SystemType,
} from "@/lib/storage/types";
import {
  MAX_RECORDS_PER_SOURCE,
  MAX_TRANSCRIPT_CHARS,
} from "@/lib/utils/constants";

interface ParsedEntry {
  rawText: string;
  fields: Record<string, string>;
  recordDate: string;
  categoryHint?: string;
  summaryHint?: string;
}

export function parseCsvRecords(rawCsv: string): Record<string, string>[] {
  const text = rawCsv.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
      i += 1;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h, idx) => h || `col_${idx}`);

  return rows.slice(1, MAX_RECORDS_PER_SOURCE + 1).map((cells) => {
    const obj: Record<string, string> = {};
    for (let j = 0; j < headers.length; j += 1) {
      obj[headers[j]] = cells[j] ?? "";
    }
    return obj;
  });
}

function flattenObjectToFields(obj: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "object") {
      out[k] = JSON.stringify(v);
    } else {
      out[k] = String(v);
    }
  }
  return out;
}

function parseDateStringToIso(val: string): string | null {
  const isoMatch = val.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const euMatch = val.match(/\b(\d{2})[./](\d{2})[./](20\d{2})\b/);
  if (euMatch) {
    const day = Number.parseInt(euMatch[1], 10);
    const month = Number.parseInt(euMatch[2], 10);
    const year = euMatch[3];
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

function extractIsoDate(fields: Record<string, string>, rawText: string): string {
  const candidateKeys = [
    "date",
    "created_at",
    "createdAt",
    "invoice_date",
    "invoiceDate",
    "timestamp",
    "issued_at",
    "recorded_at",
    "updated_at",
  ];
  for (const key of candidateKeys) {
    const val = fields[key];
    if (val) {
      const parsed = parseDateStringToIso(val);
      if (parsed) return parsed;
    }
  }
  const inlineParsed = parseDateStringToIso(rawText);
  if (inlineParsed) return inlineParsed;
  return new Date().toISOString().slice(0, 10);
}

export function parseSystemDump(source: SystemDumpSource): ParsedEntry[] {
  const content = source.rawContent.slice(0, MAX_TRANSCRIPT_CHARS).trim();
  if (!content) return [];

  if (source.format === "csv") {
    const rows = parseCsvRecords(content);
    return rows.map((fields) => {
      const rawText = Object.entries(fields)
        .map(([k, v]) => `${k}: ${v}`)
        .join(" | ");
      return {
        rawText,
        fields,
        recordDate: extractIsoDate(fields, rawText),
        categoryHint:
          fields.category ||
          fields.record_type ||
          fields.recordType ||
          fields.type ||
          "",
        summaryHint:
          fields.summary ||
          fields.description ||
          fields.invoice_number ||
          fields.invoiceNumber ||
          fields.ticket_id ||
          fields.ticketId ||
          "",
      };
    });
  }

  if (source.format === "json") {
    try {
      const parsed = JSON.parse(content) as unknown;
      let items: Record<string, unknown>[] = [];
      if (Array.isArray(parsed)) {
        items = parsed.filter(
          (x): x is Record<string, unknown> =>
            typeof x === "object" && x !== null
        );
      } else if (typeof parsed === "object" && parsed !== null) {
        const record = parsed as Record<string, unknown>;
        const nestedKey = [
          "records",
          "items",
          "messages",
          "invoices",
          "rows",
          "tickets",
        ].find((k) => Array.isArray(record[k]));
        if (nestedKey) {
          items = (record[nestedKey] as unknown[]).filter(
            (x): x is Record<string, unknown> =>
              typeof x === "object" && x !== null
          );
        } else {
          items = [record];
        }
      }

      return items.slice(0, MAX_RECORDS_PER_SOURCE).map((obj) => {
        const fields = flattenObjectToFields(obj);
        const rawText =
          fields.transcript ||
          fields.body ||
          fields.message ||
          fields.content ||
          Object.entries(fields)
            .map(([k, v]) => `${k}: ${v}`)
            .join(" | ");
        return {
          rawText,
          fields,
          recordDate: extractIsoDate(fields, rawText),
          categoryHint:
            fields.category ||
            fields.record_type ||
            fields.recordType ||
            fields.type ||
            "",
          summaryHint:
            fields.subject ||
            fields.summary ||
            fields.ticket_id ||
            fields.ticketId ||
            fields.invoice_number ||
            "",
        };
      });
    } catch {
      // Fall back to line-block parsing if JSON payload is malformed
    }
  }

  // TXT / Markdown transcript segmentation
  const blocks = content
    .split(/\n\s*(?:---+|===+)\s*\n|\n(?=\[(?:Ticket|Thread|Case|Log))/i)
    .map((b) => b.trim())
    .filter((b) => b.length > 0)
    .slice(0, MAX_RECORDS_PER_SOURCE);

  return blocks.map((block) => {
    const firstLine = block.split(/\r?\n/)[0]?.trim() ?? "Support Transcript";
    return {
      rawText: block,
      fields: {},
      recordDate: extractIsoDate({}, block),
      categoryHint: "",
      summaryHint: firstLine.slice(0, 90),
    };
  });
}

function inferCategory(
  systemType: SystemType,
  entry: ParsedEntry
): RecordCategory {
  const hint = (entry.categoryHint ?? "").toLowerCase();
  const textLower = entry.rawText.toLowerCase();
  const statusLower = (
    entry.fields.status ||
    entry.fields.dispute_status ||
    entry.fields.legal_hold ||
    ""
  ).toLowerCase();

  if (
    hint.includes("legal_hold") ||
    hint.includes("litigation") ||
    statusLower === "legal_hold" ||
    statusLower === "true" && entry.fields.legal_hold
  ) {
    return "active_legal_hold";
  }

  if (
    hint.includes("chargeback") ||
    statusLower.includes("chargeback") ||
    statusLower.includes("open_dispute") ||
    textLower.includes("open chargeback")
  ) {
    return "open_chargeback";
  }

  if (hint.includes("payroll") || textLower.includes("payroll")) {
    return "statutory_payroll";
  }

  if (
    hint.includes("tax_invoice") ||
    hint.includes("invoice") ||
    systemType === "BILLING"
  ) {
    return "tax_invoice_ledger";
  }

  if (
    hint.includes("marketing") ||
    hint.includes("newsletter") ||
    textLower.includes("newsletter_opt_in") ||
    textLower.includes("campaign")
  ) {
    return "marketing_profile";
  }

  if (hint.includes("analytics") || systemType === "TELEMETRY") {
    return "analytics_events";
  }

  if (hint.includes("support") || systemType === "SUPPORT") {
    return "support_chat";
  }

  return "crm_profile";
}

function findMatchedIdentifiers(
  entry: ParsedEntry,
  subject: SubjectIdentifiers,
  knownCustomerIds: Set<string>
): string[] {
  const matches = new Set<string>();
  const textLower = entry.rawText.toLowerCase();

  const subjectEmail = normalizeEmail(subject.email);
  if (subjectEmail && textLower.includes(subjectEmail)) {
    matches.add(`email:${subjectEmail}`);
  }
  for (const extra of subject.extraEmails ?? []) {
    const norm = normalizeEmail(extra);
    if (norm && textLower.includes(norm)) {
      matches.add(`email:${norm}`);
    }
  }

  if (subject.phone) {
    const subDigits = normalizeDigits(subject.phone);
    if (subDigits.length >= 7) {
      const textDigits = normalizeDigits(entry.rawText);
      if (textDigits.includes(subDigits)) {
        matches.add(`phone:${subject.phone}`);
      }
    }
  }

  if (subject.iban) {
    const subIban = normalizeIban(subject.iban);
    if (subIban.length >= 15 && normalizeIban(entry.rawText).includes(subIban)) {
      matches.add(`iban:${subIban}`);
    }
  }

  for (const cid of knownCustomerIds) {
    const trimmedCid = cid.trim();
    if (!trimmedCid) continue;
    const escapedCid = trimmedCid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const cidBoundaryRegex = new RegExp(
      `(?<![a-z0-9_-])${escapedCid}(?![a-z0-9_-])`,
      "i"
    );
    if (cidBoundaryRegex.test(entry.rawText)) {
      matches.add(`customerId:${trimmedCid}`);
    }
  }

  if (subject.name.trim().length >= 4) {
    const nameLower = subject.name.trim().toLowerCase();
    if (textLower.includes(nameLower)) {
      matches.add(`name:${subject.name.trim()}`);
    }
  }

  return Array.from(matches);
}

function extractCustomerId(fields: Record<string, string>, rawText: string): string | null {
  const fieldVal =
    fields.customer_id ||
    fields.customerId ||
    fields.account_id ||
    fields.accountId ||
    "";
  if (fieldVal.trim().length >= 3) return fieldVal.trim();
  const inline = rawText.match(/\b(cust_[A-Za-z0-9_-]{3,24})\b/i);
  return inline ? inline[1] : null;
}

export interface DiscoveryOutput {
  records: DiscoveredRecord[];
  summary: RedactionSummary;
  discoveredCustomerIds: string[];
}

export function discoverSubjectRecords(
  subject: SubjectIdentifiers,
  sources: SystemDumpSource[],
  requestType: DsarRequestType,
  policy: RetentionPolicyConfig,
  evaluationDateIso: string = new Date().toISOString()
): DiscoveryOutput {
  const knownCustomerIds = new Set<string>();
  if (subject.customerId?.trim()) {
    knownCustomerIds.add(subject.customerId.trim());
  }

  const parsedBySource = sources.map((source) => ({
    source,
    entries: parseSystemDump(source),
  }));

  // Pass 1: discover secondary customerIds from primary CRM/Support matches
  for (const { source, entries } of parsedBySource) {
    for (const entry of entries) {
      const matched = findMatchedIdentifiers(entry, subject, knownCustomerIds);
      if (matched.length > 0 && (source.systemType === "CRM" || matched.some((m) => m.startsWith("email:")))) {
        const cid = extractCustomerId(entry.fields, entry.rawText);
        if (cid) knownCustomerIds.add(cid);
      }
    }
  }

  // Pass 2: collect all matching records across all sources with chained customerIds
  const records: DiscoveredRecord[] = [];
  const allForeignValues: string[] = [];
  let subjectIdentifiersPreserved = 0;

  let recordSeq = 0;
  for (const { source, entries } of parsedBySource) {
    for (const entry of entries) {
      const matchedIdentifiers = findMatchedIdentifiers(
        entry,
        subject,
        knownCustomerIds
      );
      if (matchedIdentifiers.length === 0) continue;

      recordSeq += 1;
      const category = inferCategory(source.systemType, entry);
      const scrub = scrubThirdPartyPii(entry.rawText, subject, {
        prefix: policy.redactionPrefix,
        scrubNames: policy.scrubThirdPartyNames,
        scrubIbans: policy.scrubThirdPartyIbans,
      });

      allForeignValues.push(...scrub.foreignValuesFound);
      subjectIdentifiersPreserved += scrub.subjectPreservedCount;

      const decision = classifyRecordRetention(
        {
          category,
          recordDate: entry.recordDate,
          requestType,
          hasThirdPartyPii: scrub.tokensCount > 0,
        },
        policy,
        evaluationDateIso
      );

      const summary =
        entry.summaryHint && entry.summaryHint.length > 0
          ? entry.summaryHint
          : `${source.systemType} record (${entry.recordDate})`;

      records.push({
        id: `rec_${source.id}_${recordSeq}`,
        sourceId: source.id,
        sourceName: source.name,
        systemType: source.systemType,
        category,
        recordDate: entry.recordDate,
        summary,
        matchedIdentifiers,
        retentionVerdict: decision.verdict,
        retentionReason: decision.reason,
        legalBasis: decision.legalBasis,
        retentionUntil: decision.retentionUntil,
        originalText: entry.rawText,
        scrubbedText: scrub.scrubbedText,
        redactionSpans: scrub.spans,
        thirdPartyTokensCount: scrub.tokensCount,
        purged: false,
      });
    }
  }

  const scrubbedBundlePayload = records.map((r) => r.scrubbedText).join("\n");
  const leakCheck = verifyZeroThirdPartyLeaks(
    scrubbedBundlePayload,
    allForeignValues,
    subject
  );

  const summary: RedactionSummary = {
    totalRecords: records.length,
    erasableCount: records.filter(
      (r) => r.retentionVerdict === "ELIGIBLE_FOR_ERASURE"
    ).length,
    taxRetentionCount: records.filter(
      (r) => r.retentionVerdict === "RETAIN_STATUTORY_TAX"
    ).length,
    legalHoldCount: records.filter(
      (r) => r.retentionVerdict === "RETAIN_LEGAL_DEFENSE"
    ).length,
    exportWithRedactionCount: records.filter(
      (r) => r.retentionVerdict === "EXPORT_WITH_REDACTION"
    ).length,
    thirdPartyTokensScrubbed: records.reduce(
      (sum, r) => sum + r.thirdPartyTokensCount,
      0
    ),
    verifiedZeroLeaks: leakCheck.verifiedZeroLeaks,
    leakedIndicators: leakCheck.leakedIndicators,
    subjectIdentifiersPreserved,
  };

  return {
    records,
    summary,
    discoveredCustomerIds: Array.from(knownCustomerIds),
  };
}
