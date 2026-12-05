import { Eye, EyeOff, Info, KeyRound, ShieldCheck, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  clearByokConfig,
  detectClientProvider,
  getByokConfig,
  setByokConfig,
  type ByokProviderChoice,
  type ByokSessionConfig,
} from "../lib/api";

interface ByokModalProps {
  open: boolean;
  serverHasKey: boolean;
  defaultModel: string;
  onClose: () => void;
  onChanged: (cfg: ByokSessionConfig | null) => void;
}

const PROVIDER_META: Record<
  Exclude<ByokProviderChoice, "auto">,
  { label: string; defaultModel: string; prefixHint: string }
> = {
  gemini: {
    label: "Google Gemini",
    defaultModel: "gemini-4-hydrogen",
    prefixHint: "AIza... / AQ...",
  },
  openai: {
    label: "OpenAI / Codex API",
    defaultModel: "gpt-4.1-mini",
    prefixHint: "sk-proj-... / sk-...",
  },
  anthropic: {
    label: "Anthropic / Claude API",
    defaultModel: "claude-sonnet-4-5",
    prefixHint: "sk-ant-...",
  },
  openrouter: {
    label: "OpenRouter",
    defaultModel: "google/gemini-3.5-flash-lite",
    prefixHint: "sk-or-...",
  },
};

export function ByokModal({
  open,
  serverHasKey,
  defaultModel,
  onClose,
  onChanged,
}: ByokModalProps) {
  const [provider, setProvider] = useState<ByokProviderChoice>("auto");
  const [inputKey, setInputKey] = useState<string>("");
  const [modelOverride, setModelOverride] = useState<string>("");
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!open) return;
    const saved = getByokConfig();
    setProvider(saved?.provider ?? "auto");
    setInputKey(saved?.apiKey ?? "");
    setModelOverride(saved?.model ?? "");
  }, [open]);

  if (!open) return null;

  const savedConfig = getByokConfig();
  const detected = detectClientProvider(inputKey, provider);
  const meta = PROVIDER_META[detected];

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputKey.trim();
    if (!trimmed) {
      clearByokConfig();
      onChanged(null);
      onClose();
      return;
    }
    const next: ByokSessionConfig = {
      apiKey: trimmed,
      provider,
      model: modelOverride.trim(),
    };
    setByokConfig(next);
    onChanged(next);
    onClose();
  };

  const handleClear = () => {
    clearByokConfig();
    setInputKey("");
    setModelOverride("");
    setProvider("auto");
    onChanged(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/25 p-4">
      <div className="w-full max-w-lg rounded-xl border border-[#E4E7EC] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E4E7EC] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#1D4ED8]" />
            <h2 className="font-display text-sm font-semibold text-[#0F172A]">
              Bring Your Own API Key (Multi-Provider BYOK)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#64748B] hover:bg-[#F8F9FB] hover:text-[#0F172A] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-3.5 text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[#475569] font-medium">Default Edge Inference</span>
              <span className="font-mono text-[11px] font-semibold text-[#059669]">
                {serverHasKey ? `${defaultModel} (Active)` : "Workers AI + Safe-Mode"}
              </span>
            </div>
            <p className="text-[#64748B] leading-relaxed">
              No key is required to use the platform. Optionally paste an API key from{" "}
              <strong className="text-[#0F172A]">Gemini</strong>,{" "}
              <strong className="text-[#0F172A]">OpenAI (Codex API)</strong>,{" "}
              <strong className="text-[#0F172A]">Anthropic (Claude API)</strong>, or{" "}
              <strong className="text-[#0F172A]">OpenRouter</strong>.
            </p>
          </div>

          <div>
            <div className="block text-xs font-medium text-[#334155] mb-1.5">
              Provider Routing
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  { id: "auto", label: "Auto" },
                  { id: "gemini", label: "Gemini" },
                  { id: "openai", label: "OpenAI" },
                  { id: "anthropic", label: "Claude" },
                  { id: "openrouter", label: "OpenRouter" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setProvider(item.id)}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    provider === item.id
                      ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]"
                      : "border-[#E4E7EC] bg-white text-[#475569] hover:bg-[#F8F9FB]"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="byok-key-input" className="text-xs font-medium text-[#334155]">
                API Key
              </label>
              {inputKey.trim().length > 0 && (
                <span className="font-mono text-[11px] font-medium text-[#1D4ED8]">
                  Routing → {meta.label}
                </span>
              )}
            </div>
            <div className="relative">
              <input
                id="byok-key-input"
                type={visible ? "text" : "password"}
                value={inputKey}
                onChange={(e) => setInputKey(e.target.value)}
                placeholder={`Paste API key (${meta.prefixHint})`}
                autoComplete="off"
                spellCheck={false}
                className="w-full h-9 rounded-lg border border-[#E4E7EC] bg-white px-3 pr-9 font-mono text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
              />
              <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                aria-label={visible ? "Hide key" : "Show key"}
              >
                {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="byok-model-input"
              className="block text-xs font-medium text-[#334155] mb-1.5"
            >
              Model ID <span className="text-[#94A3B8] font-normal">(optional override)</span>
            </label>
            <input
              id="byok-model-input"
              type="text"
              value={modelOverride}
              onChange={(e) => setModelOverride(e.target.value)}
              placeholder={`Default: ${meta.defaultModel}`}
              spellCheck={false}
              className="w-full h-9 rounded-lg border border-[#E4E7EC] bg-white px-3 font-mono text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-start gap-2 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]/70 p-2.5 text-[11.5px] text-[#065F46]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#059669] mt-0.5" />
              <span>
                Stored strictly in browser <code className="font-mono">sessionStorage</code> and
                transmitted only in <code className="font-mono">X-User-LLM-Key</code> POST
                headers. Never saved in D1, logged, or exported in{" "}
                <code className="font-mono">/audit</code>.
              </span>
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-[#E4E7EC] bg-[#F8F9FB] p-2.5 text-[11px] text-[#475569]">
              <Info className="h-3.5 w-3.5 shrink-0 text-[#64748B] mt-0.5" />
              <span>
                Standard REST API keys (<code className="font-mono">AIza...</code>,{" "}
                <code className="font-mono">sk-...</code>,{" "}
                <code className="font-mono">sk-ant-...</code>,{" "}
                <code className="font-mono">sk-or-...</code>) work directly. CLI OAuth sessions
                (Claude Code / Codex CLI) require an API key from your provider console.
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            {savedConfig ? (
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-1.5 text-xs font-medium text-[#DC2626] hover:bg-[#FEE2E2] transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Use Server Default
              </button>
            ) : (
              <span className="text-[11px] text-[#64748B]">Clears automatically on tab close</span>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[#E4E7EC] bg-white px-3.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#F8F9FB] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E293B] transition-colors cursor-pointer"
              >
                Save for Session
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
