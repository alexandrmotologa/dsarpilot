import type { DsarWorkspaceState } from "@/lib/storage/types";

const WORKSPACE_ID_KEY = "dsarpilot_workspace_id_v1";
const WORKSPACE_DATA_PREFIX = "dsarpilot_workspace_data_v1_";
const BYOK_KEY_STORAGE = "dsarpilot_byok_config_v1";

export interface ByokConfig {
  provider: "gemini" | "openai" | "anthropic";
  apiKey: string;
  webhookUrl: string;
}

export function getOrCreateWorkspaceId(): string {
  if (typeof window === "undefined") return "default-cleanroom";
  const existing = window.localStorage.getItem(WORKSPACE_ID_KEY);
  if (existing && /^[a-zA-Z0-9_-]{3,48}$/.test(existing)) {
    return existing;
  }
  const suffix = Math.random().toString(36).slice(2, 10);
  const generated = `cleanroom-${suffix}`;
  window.localStorage.setItem(WORKSPACE_ID_KEY, generated);
  return generated;
}

export function readLocalWorkspace(
  workspaceId: string
): DsarWorkspaceState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(
      `${WORKSPACE_DATA_PREFIX}${workspaceId}`
    );
    if (!raw) return null;
    return JSON.parse(raw) as DsarWorkspaceState;
  } catch {
    return null;
  }
}

export function writeLocalWorkspace(state: DsarWorkspaceState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${WORKSPACE_DATA_PREFIX}${state.workspaceId}`,
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function readByokConfig(): ByokConfig {
  if (typeof window === "undefined") {
    return { provider: "gemini", apiKey: "", webhookUrl: "" };
  }
  try {
    const raw = window.localStorage.getItem(BYOK_KEY_STORAGE);
    if (!raw) return { provider: "gemini", apiKey: "", webhookUrl: "" };
    const parsed = JSON.parse(raw) as Partial<ByokConfig>;
    return {
      provider:
        parsed.provider === "openai" || parsed.provider === "anthropic"
          ? parsed.provider
          : "gemini",
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      webhookUrl: typeof parsed.webhookUrl === "string" ? parsed.webhookUrl : "",
    };
  } catch {
    return { provider: "gemini", apiKey: "", webhookUrl: "" };
  }
}

export function writeByokConfig(cfg: ByokConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BYOK_KEY_STORAGE, JSON.stringify(cfg));
  } catch {
    // Ignore
  }
}
