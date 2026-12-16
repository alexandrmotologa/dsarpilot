"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useWorkspace } from "@/lib/storage/store";
import type { ByokConfig } from "@/lib/storage/local-store";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

function SettingsForm({
  initialConfig,
  onSaveConfig,
  onClose,
}: {
  initialConfig: ByokConfig;
  onSaveConfig: (cfg: ByokConfig) => void;
  onClose: () => void;
}) {
  const [provider, setProvider] = useState(initialConfig.provider);
  const [apiKey, setApiKey] = useState(initialConfig.apiKey);
  const [webhookUrl, setWebhookUrl] = useState(initialConfig.webhookUrl);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveConfig({
      provider,
      apiKey: apiKey.trim(),
      webhookUrl: webhookUrl.trim(),
    });
    onClose();
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="space-y-1.5">
        <label
          htmlFor="byok-provider"
          className="block text-xs font-medium text-[#1E293B]"
        >
          Optional BYOK AI Provider
        </label>
        <select
          id="byok-provider"
          value={provider}
          onChange={(e) =>
            setProvider(e.target.value as "gemini" | "openai" | "anthropic")
          }
          className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B]"
        >
          <option value="gemini">Google Gemini</option>
          <option value="openai">OpenAI</option>
          <option value="anthropic">Anthropic Claude</option>
        </select>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="byok-api-key"
          className="block text-xs font-medium text-[#1E293B]"
        >
          Optional API Key (stored in browser only)
        </label>
        <input
          id="byok-api-key"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder="Leave blank to use server key or deterministic GDPR template"
          className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B] placeholder:text-[#64748B]"
        />
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="outbox-webhook-url"
          className="block text-xs font-medium text-[#1E293B]"
        >
          Public Outbox Webhook URL (Slack / Compliance Endpoint)
        </label>
        <input
          id="outbox-webhook-url"
          type="url"
          value={webhookUrl}
          onChange={(e) => setWebhookUrl(e.target.value)}
          placeholder="https://hooks.slack.com/services/..."
          className="w-full rounded border border-[#78716C] bg-white px-3 py-2 text-sm text-[#1E293B] placeholder:text-[#64748B]"
        />
        <p className="text-[11px] text-[#475569]">
          Protected by anti-SSRF validation; private and local network targets are blocked.
        </p>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded border border-[#D6D3D1] bg-white px-3 py-2 text-xs font-medium text-[#1E293B] hover:bg-[#F5F5F4] cursor-pointer whitespace-nowrap shrink-0"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="rounded bg-[#1E293B] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0F172A] active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
        >
          Save Preferences
        </button>
      </div>
    </form>
  );
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const { byokConfig, updateByokConfig } = useWorkspace();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const firstInput = dialogRef.current?.querySelector<HTMLElement>(
      "select, input, button"
    );
    firstInput?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      prevFocused?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-lg border border-[#D6D3D1] bg-white p-5 shadow-lg"
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#E7E5E4] pb-3">
          <h2
            id="settings-modal-title"
            className="text-base font-semibold text-[#1E293B]"
          >
            AI &amp; Outbox Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings modal"
            className="rounded p-1 text-[#475569] hover:bg-[#F5F5F4] hover:text-[#1E293B] cursor-pointer whitespace-nowrap shrink-0"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <SettingsForm
          initialConfig={byokConfig}
          onSaveConfig={updateByokConfig}
          onClose={onClose}
        />
      </div>
    </div>
  );
}
