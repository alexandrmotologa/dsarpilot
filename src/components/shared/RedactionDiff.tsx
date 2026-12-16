"use client";

import type { DiscoveredRecord } from "@/lib/storage/types";

interface RedactionDiffProps {
  record: DiscoveredRecord;
  subjectEmail: string;
}

function renderScrubbedHighlighted(text: string) {
  const tokenRegex = /(\[[A-Z0-9_]+_(?:EMAIL|PHONE|IBAN|TAX_ID|NAME)_\d+\])/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (tokenRegex.test(part)) {
      tokenRegex.lastIndex = 0;
      return (
        <mark
          key={idx}
          className="rounded bg-[#FEE2E2] px-1 py-0.5 font-mono text-[11px] font-semibold text-[#991B1B] border border-[#FCA5A5]"
        >
          {part}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderOriginalWithSpans(record: DiscoveredRecord) {
  if (record.redactionSpans.length === 0) {
    return <span>{record.originalText}</span>;
  }
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (let i = 0; i < record.redactionSpans.length; i += 1) {
    const span = record.redactionSpans[i];
    if (span.start > cursor) {
      nodes.push(
        <span key={`t_${i}`}>{record.originalText.slice(cursor, span.start)}</span>
      );
    }
    nodes.push(
      <span
        key={`s_${i}`}
        className="rounded bg-[#FEF3C7] px-1 py-0.5 font-mono text-[11px] text-[#92400E] underline decoration-[#991B1B] decoration-wavy"
        title={`Flagged ${span.piiType} -> ${span.replacementToken}`}
      >
        {record.originalText.slice(span.start, span.end)}
      </span>
    );
    cursor = span.end;
  }
  if (cursor < record.originalText.length) {
    nodes.push(<span key="tail">{record.originalText.slice(cursor)}</span>);
  }
  return nodes;
}

export function RedactionDiff({ record, subjectEmail }: RedactionDiffProps) {
  return (
    <div className="rounded-md border border-[#E7E5E4] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7E5E4] bg-[#F5F5F4] px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-[#1E293B]">
            {record.sourceName} ({record.systemType})
          </p>
          <p className="text-[11px] text-[#475569]">
            Preserves subject ({subjectEmail}) while scrubbing third-party PII
          </p>
        </div>
        <span className="inline-flex items-center rounded border border-[#E7E5E4] bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-[#991B1B] tabular-nums whitespace-nowrap shrink-0">
          {record.thirdPartyTokensCount} tokens redacted
        </span>
      </div>

      <div className="grid grid-cols-1 divide-y divide-[#E7E5E4] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        <div className="p-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
            Raw Source Extract
          </p>
          <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#1E293B]">
            {renderOriginalWithSpans(record)}
          </pre>
        </div>
        <div className="bg-[#FAFAF9] p-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#15803D]">
            Art. 15 Scrubbed Output
          </p>
          <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#1E293B]">
            {renderScrubbedHighlighted(record.scrubbedText)}
          </pre>
        </div>
      </div>
    </div>
  );
}
