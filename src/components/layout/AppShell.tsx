"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  CheckCircle2,
  Database,
  FileCheck2,
  Inbox,
  Menu,
  Scale,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { SettingsModal } from "@/components/layout/SettingsModal";
import { useWorkspace } from "@/lib/storage/store";

const NAV_ITEMS = [
  { href: "/", label: "SLA Inbox", icon: Inbox },
  { href: "/requests", label: "Redaction Workbench", icon: Scale },
  { href: "/deliverables", label: "Deliverables", icon: FileCheck2 },
  { href: "/retention", label: "Retention Rules", icon: SlidersHorizontal },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { storageMode, isSaving, toasts, dismissToast } = useWorkspace();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF9] text-[#1E293B]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-[#1E293B] focus:px-3 focus:py-2 focus:text-xs font-medium text-white shadow-md"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-[#E7E5E4] bg-[#FAFAF9]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6 min-w-0">
            <Link
              href="/"
              className="flex items-center gap-2 font-semibold text-[#1E293B] whitespace-nowrap shrink-0"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded border border-[#1E293B] bg-[#1E293B] font-mono text-xs font-bold text-[#FAFAF9]">
                DP
              </span>
              <span className="text-base tracking-tight">dsarpilot</span>
            </Link>

            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? "bg-[#1E293B] text-white"
                        : "text-[#475569] hover:bg-[#F5F5F4] hover:text-[#1E293B]"
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className="hidden sm:inline-flex items-center gap-1.5 rounded border border-[#E7E5E4] bg-white px-2.5 py-1 font-mono text-[11px] font-medium text-[#475569] whitespace-nowrap shrink-0"
              title={
                storageMode === "supabase"
                  ? "Persisted to isolated dsarpilot_* Postgres tables"
                  : "Persisted in browser localStorage"
              }
            >
              <Database className="h-3 w-3 text-[#15803D]" strokeWidth={1.75} aria-hidden="true" />
              <span>
                {isSaving
                  ? "Saving..."
                  : storageMode === "supabase"
                    ? "Supabase Vault"
                    : "Local Vault"}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open AI and webhook settings"
              className="inline-flex items-center gap-1.5 rounded border border-[#D6D3D1] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Settings className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Settings</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle navigation menu"
              className="inline-flex md:hidden items-center justify-center rounded border border-[#D6D3D1] bg-white p-2 text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0"
            >
              {mobileMenuOpen ? (
                <X className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Menu className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-[#E7E5E4] bg-white px-4 py-2 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/"
                    : pathname.startsWith(item.href);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`inline-flex items-center gap-2 rounded px-3 py-2 text-sm font-medium whitespace-nowrap shrink-0 ${
                      active
                        ? "bg-[#1E293B] text-white"
                        : "text-[#475569] hover:bg-[#F5F5F4] hover:text-[#1E293B]"
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 focus:outline-none"
      >
        {children}
      </main>

      <footer className="border-t border-[#E7E5E4] bg-white py-4 text-xs text-[#475569]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6">
          <span>
            dsarpilot Cleanroom Vault · GDPR Art. 12, 15 &amp; 17 Deterministic Enforcement
          </span>
          <span className="font-mono text-[11px] tabular-nums">
            Zero-Mock Policy Engine
          </span>
        </div>
      </footer>

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`flex items-start justify-between gap-3 rounded-md border px-3.5 py-2.5 text-xs shadow-md ${
                toast.tone === "error"
                  ? "border-[#FCA5A5] bg-[#FEE2E2] text-[#991B1B]"
                  : toast.tone === "success"
                    ? "border-[#86EFAC] bg-[#DCFCE7] text-[#15803D]"
                    : "border-[#D6D3D1] bg-white text-[#1E293B]"
              }`}
            >
              <div className="flex items-start gap-2">
                {toast.tone === "error" ? (
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                )}
                <span className="leading-snug">{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="rounded p-0.5 hover:bg-black/5 cursor-pointer shrink-0"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          ))}
        </div>
      )}

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
