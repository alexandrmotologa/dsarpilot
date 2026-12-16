import type { RedactionSpan } from "@/lib/storage/types";

export interface SubjectIdentifiers {
  name: string;
  email: string;
  phone?: string;
  iban?: string;
  customerId?: string;
  extraEmails?: string[];
}

export interface ScrubOptions {
  prefix?: string;
  scrubNames?: boolean;
  scrubIbans?: boolean;
}

export interface ScrubResult {
  scrubbedText: string;
  spans: RedactionSpan[];
  tokensCount: number;
  subjectPreservedCount: number;
  foreignValuesFound: string[];
}

export function normalizeDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export function normalizeIban(value: string): string {
  return value.replace(/\s+/g, "").toUpperCase();
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function isSubjectEmail(candidate: string, subject: SubjectIdentifiers): boolean {
  const norm = normalizeEmail(candidate);
  if (norm === normalizeEmail(subject.email)) return true;
  if (subject.extraEmails?.some((e) => normalizeEmail(e) === norm)) return true;
  return false;
}

function isSubjectPhone(candidate: string, subject: SubjectIdentifiers): boolean {
  if (!subject.phone) return false;
  const subDigits = normalizeDigits(subject.phone);
  const candDigits = normalizeDigits(candidate);
  if (subDigits.length < 7 || candDigits.length < 7) return false;
  if (subDigits === candDigits) return true;
  if (subDigits.length >= 9 && candDigits.length >= 9) {
    return subDigits.slice(-9) === candDigits.slice(-9);
  }
  return candDigits.endsWith(subDigits) || subDigits.endsWith(candDigits);
}

function isSubjectIban(candidate: string, subject: SubjectIdentifiers): boolean {
  if (!subject.iban) return false;
  return normalizeIban(candidate) === normalizeIban(subject.iban);
}

function isSubjectName(candidate: string, subject: SubjectIdentifiers): boolean {
  const a = candidate.trim().toLowerCase().replace(/\s+/g, " ");
  const b = subject.name.trim().toLowerCase().replace(/\s+/g, " ");
  return a === b;
}

function looksLikeDateOrId(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (/^\d{4}[-/]\d{2}[-/]\d{2}$/.test(trimmed)) return true;
  if (/^\d{2}[-/]\d{2}[-/]\d{4}$/.test(trimmed)) return true;
  if (/^\d{1,4}\.\d{2}$/.test(trimmed)) return true;
  return false;
}

interface RawMatch {
  start: number;
  end: number;
  piiType: RedactionSpan["piiType"];
  raw: string;
  canonicalKey: string;
}

export function scrubThirdPartyPii(
  text: string,
  subject: SubjectIdentifiers,
  options: ScrubOptions = {}
): ScrubResult {
  const prefix = (options.prefix ?? "REDACTED_THIRD_PARTY").replace(
    /[^A-Z0-9_]/gi,
    "_"
  );
  const scrubNames = options.scrubNames ?? true;
  const scrubIbans = options.scrubIbans ?? true;

  const candidates: RawMatch[] = [];
  let subjectPreservedCount = 0;

  // 1. Emails
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  for (const m of text.matchAll(emailRegex)) {
    const raw = m[0];
    const start = m.index ?? 0;
    if (isSubjectEmail(raw, subject)) {
      subjectPreservedCount += 1;
      continue;
    }
    candidates.push({
      start,
      end: start + raw.length,
      piiType: "email",
      raw,
      canonicalKey: `email:${normalizeEmail(raw)}`,
    });
  }

  // 2. IBANs (supports spaces between 4-char blocks)
  if (scrubIbans) {
    const ibanRegex =
      /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;
    for (const m of text.matchAll(ibanRegex)) {
      const raw = m[0];
      const norm = normalizeIban(raw);
      if (norm.length < 15 || norm.length > 34) continue;
      const start = m.index ?? 0;
      if (isSubjectIban(raw, subject)) {
        subjectPreservedCount += 1;
        continue;
      }
      candidates.push({
        start,
        end: start + raw.length,
        piiType: "iban",
        raw,
        canonicalKey: `iban:${norm}`,
      });
    }
  }

  // 3. Phone numbers (international or local with >= 8 digits, avoiding dates/IDs)
  const phoneRegex = /(?<![A-Z0-9-])(?:\+?\d[\d\s().-]{7,18}\d)(?!\d)/g;
  for (const m of text.matchAll(phoneRegex)) {
    const raw = m[0].trim();
    if (looksLikeDateOrId(raw)) continue;
    const digits = normalizeDigits(raw);
    if (digits.length < 8 || digits.length > 15) continue;
    // Ignore invoice/reference numeric tails preceded by a dash-letter code
    const start = (m.index ?? 0) + (m[0].length - m[0].trimStart().length);
    const prevChar = start > 0 ? text[start - 1] : "";
    if (prevChar === "-" || prevChar === "#") continue;

    if (isSubjectPhone(raw, subject)) {
      subjectPreservedCount += 1;
      continue;
    }
    candidates.push({
      start,
      end: start + raw.length,
      piiType: "phone",
      raw,
      canonicalKey: `phone:${digits}`,
    });
  }

  // 4. National / Tax IDs explicitly labeled (e.g. IDNP, SSN, TIN, Tax ID)
  const taxIdRegex =
    /\b(?:IDNP|SSN|TIN|Tax ID|TaxID)\s*[:#]\s*([A-Z0-9-]{6,20})\b/gi;
  for (const m of text.matchAll(taxIdRegex)) {
    const value = m[1];
    const fullStart = m.index ?? 0;
    const offsetInMatch = m[0].lastIndexOf(value);
    const start = fullStart + offsetInMatch;
    if (
      subject.customerId &&
      value.toLowerCase() === subject.customerId.toLowerCase()
    ) {
      subjectPreservedCount += 1;
      continue;
    }
    candidates.push({
      start,
      end: start + value.length,
      piiType: "tax_id",
      raw: value,
      canonicalKey: `tax_id:${value.toUpperCase()}`,
    });
  }

  // 5. Tagged non-subject names (Unicode aware for EU names with diacritics)
  if (scrubNames) {
    const nameRegex =
      /\b(?:Agent|Support Agent|Reviewer|Manager|CC|Handled by|Assigned to|Colleague|Customer|Witness)\s*:\s*(\p{Lu}[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+){1,2})/gu;
    for (const m of text.matchAll(nameRegex)) {
      const value = m[1].trim();
      const fullStart = m.index ?? 0;
      const offsetInMatch = m[0].indexOf(value);
      const start = fullStart + offsetInMatch;
      if (isSubjectName(value, subject)) {
        subjectPreservedCount += 1;
        continue;
      }
      candidates.push({
        start,
        end: start + value.length,
        piiType: "person_name",
        raw: value,
        canonicalKey: `name:${value.toLowerCase()}`,
      });
    }
  }

  // Deduplicate overlapping spans (keep longer or earlier priority: email/iban > phone > name)
  const priority: Record<RedactionSpan["piiType"], number> = {
    email: 5,
    iban: 4,
    tax_id: 3,
    phone: 2,
    person_name: 1,
  };

  candidates.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return priority[b.piiType] - priority[a.piiType];
  });

  const nonOverlapping: RawMatch[] = [];
  for (const item of candidates) {
    const prev = nonOverlapping[nonOverlapping.length - 1];
    if (!prev || item.start >= prev.end) {
      nonOverlapping.push(item);
    } else if (priority[item.piiType] > priority[prev.piiType]) {
      nonOverlapping[nonOverlapping.length - 1] = item;
    }
  }

  const tokenCounters: Record<RedactionSpan["piiType"], number> = {
    email: 0,
    phone: 0,
    iban: 0,
    tax_id: 0,
    person_name: 0,
  };
  const keyToToken = new Map<string, string>();
  const foreignValuesSet = new Set<string>();

  const typeLabel: Record<RedactionSpan["piiType"], string> = {
    email: "EMAIL",
    phone: "PHONE",
    iban: "IBAN",
    tax_id: "TAX_ID",
    person_name: "NAME",
  };

  const spans: RedactionSpan[] = [];
  let cursor = 0;
  let out = "";

  for (const match of nonOverlapping) {
    let token = keyToToken.get(match.canonicalKey);
    if (!token) {
      tokenCounters[match.piiType] += 1;
      token = `[${prefix}_${typeLabel[match.piiType]}_${tokenCounters[match.piiType]}]`;
      keyToToken.set(match.canonicalKey, token);
    }
    foreignValuesSet.add(match.raw);

    out += text.slice(cursor, match.start);
    out += token;
    cursor = match.end;

    const preview =
      match.raw.length > 6
        ? `${match.raw.slice(0, 2)}***${match.raw.slice(-2)}`
        : "***";

    spans.push({
      start: match.start,
      end: match.end,
      piiType: match.piiType,
      originalPreview: preview,
      replacementToken: token,
    });
  }
  out += text.slice(cursor);

  return {
    scrubbedText: out,
    spans,
    tokensCount: spans.length,
    subjectPreservedCount,
    foreignValuesFound: Array.from(foreignValuesSet),
  };
}

export function verifyZeroThirdPartyLeaks(
  bundleText: string,
  foreignValues: string[],
  subject: SubjectIdentifiers
): { verifiedZeroLeaks: boolean; leakedIndicators: string[] } {
  const leaked = new Set<string>();

  for (const val of foreignValues) {
    const trimmed = val.trim();
    if (trimmed.length < 4) continue;
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const boundaryRe = new RegExp(`(?<![\\p{L}0-9._%+-])${escaped}(?![\\p{L}0-9._%+-])`, "iu");
    if (boundaryRe.test(bundleText)) {
      leaked.add(trimmed);
    }
  }

  // Independent scan for any stray non-subject email
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  for (const m of bundleText.matchAll(emailRegex)) {
    const found = m[0];
    if (!isSubjectEmail(found, subject)) {
      leaked.add(found);
    }
  }

  // Independent scan for any stray non-subject IBAN
  const ibanRegex =
    /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;
  for (const m of bundleText.matchAll(ibanRegex)) {
    const found = m[0];
    const norm = normalizeIban(found);
    if (norm.length >= 15 && norm.length <= 34 && !isSubjectIban(found, subject)) {
      leaked.add(found);
    }
  }

  // Independent scan for any stray non-subject phone number
  const phoneRegex = /(?<![A-Z0-9-])(?:\+?\d[\d\s().-]{7,18}\d)(?!\d)/g;
  for (const m of bundleText.matchAll(phoneRegex)) {
    const raw = m[0].trim();
    if (looksLikeDateOrId(raw)) continue;
    const digits = normalizeDigits(raw);
    if (digits.length < 8 || digits.length > 15) continue;
    const start = (m.index ?? 0) + (m[0].length - m[0].trimStart().length);
    const prevChar = start > 0 ? bundleText[start - 1] : "";
    if (prevChar === "-" || prevChar === "#") continue;
    if (!isSubjectPhone(raw, subject)) {
      leaked.add(raw);
    }
  }

  const leakedIndicators = Array.from(leaked);
  return {
    verifiedZeroLeaks: leakedIndicators.length === 0,
    leakedIndicators,
  };
}
