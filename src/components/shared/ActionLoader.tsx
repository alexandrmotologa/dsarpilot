"use client";

import { Loader2 } from "lucide-react";

interface ActionLoaderProps {
  label?: string;
}

export function ActionLoader({ label = "Processing..." }: ActionLoaderProps) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] whitespace-nowrap shrink-0">
      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1E293B]" strokeWidth={1.75} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
