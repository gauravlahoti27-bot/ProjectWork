import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { useFormat } from "../hooks/useFormat";
import { useQuery } from "../hooks/useQuery";
import { api } from "../services/api";
import type { CopilotMessage, CopilotMeta, DashboardSummary, ViewTab } from "../types";

interface AiCopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: ViewTab;
  onTriggerAction?: (actionType: string) => void;
}

interface ChatResponse extends CopilotMeta { answer: string; aiAvailable: boolean; source: "gemini" | "database" }
interface HistoryRow { id: string; role: string; content: string; meta: CopilotMeta | null; createdAt: string }

const WELCOME: CopilotMessage = {
  id: "welcome", sender: "ai", timestamp: "", type: "standard",
  text: "Ask about stock-out risk, expiring batches, reorders, suppliers or unusual consumption. I answer only from your inventory data, I can suggest actions, and I never change stock or orders myself.",
};

export const AiCopilotDrawer: React.FC<AiCopilotDrawerProps> = ({ isOpen, onClose, activeTab, onTriggerAction }) => {
  const { facilityId, aiAvailable } = useAuth();
  const f = useFormat();
  const [messages, setMessages] = useState<CopilotMessage[]>([WELCOME]);
  const [inputVal, setInputVal] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const summary = useQuery(() => api.get<DashboardSummary>(`/dashboard/summary${facilityId ? `?facilityId=${facilityId}` : ""}`), [facilityId], isOpen);

  useEffect(() => { endRef.current?.scrollIntoView?.({ behavior: "smooth" }); }, [messages, loading]);

  // Conversation history is stored on the server per user.
  useEffect(() => {
    if (!isOpen) return;
    api.get<HistoryRow[]>("/copilot/history").then((rows) => {
      if (!rows.length) return;
      setMessages([WELCOME, ...rows.map((r): CopilotMessage => ({ id: r.id, sender: r.role === "user" ? "user" : "ai", text: r.content, timestamp: new Date(r.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), meta: r.meta ?? undefined }))]);
    }).catch(() => undefined);
  }, [isOpen]);

  const stamp = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const send = async (custom?: string) => {
    const text = (custom ?? inputVal).trim();
    if (!text || loading) return;
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, sender: "user", text, timestamp: stamp() }]);
    if (!custom) setInputVal("");
    setLoading(true);
    try {
      const r = await api.post<ChatResponse>("/copilot/chat", { message: text, activeTab });
      setMessages((prev) => [...prev, { id: `a-${Date.now()}`, sender: "ai", text: r.answer, timestamp: stamp(), type: "standard", meta: r }]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "The Copilot could not answer.";
      setMessages((prev) => [...prev, { id: `e-${Date.now()}`, sender: "ai", text: `${msg} You can try again, or use the module screens directly.`, timestamp: stamp(), type: "standard" }]);
    } finally { setLoading(false); }
  };

  if (!isOpen) return null;
  const quickPrompts = ["Which medicines are likely to run out soon?", "Which batches expire in the next 30 days?", "What should I reorder?", "Which supplier has the best delivery record?"];
  const s = summary.data;

  return (
    <aside id="medchain-copilot-drawer" className="fixed right-0 top-20 bottom-0 w-80 bg-[#ffffff] border-l border-[#c4c6cf] shadow-2xl z-30 flex flex-col transition-all duration-300">
      <div className="p-4 border-b border-[#c4c6cf] bg-[#eceef1] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded bg-[#90efef]/40 flex items-center justify-center text-[#006e6e]"><span className="material-symbols-outlined text-[20px]">smart_toy</span></div>
          <div>
            <h2 className="font-serif-title font-bold text-[16px] text-[#000a1e] leading-none">AI Copilot</h2>
            <span className="text-[10px] text-[#74777f] font-mono">{aiAvailable ? "Gemini + your inventory data" : "AI not configured · database answers"}</span>
          </div>
        </div>
        <button id="close-copilot-btn" onClick={onClose} aria-label="Close Copilot" className="w-7 h-7 rounded-full flex items-center justify-center text-[#44474e] hover:bg-[#e0e3e6] transition-colors" title="Close Copilot">
          <span className="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#f7f9fc]">
        <div id="copilot-reasoning-engine-card" className="bg-[#90efef]/20 p-3.5 rounded-xl border border-[#90efef]/50 shadow-xs relative overflow-hidden">
          <div className="flex items-center gap-1.5 text-[#006e6e] mb-1">
            <span className="material-symbols-outlined text-[16px] text-[#006e6e]">monitoring</span>
            <p className="text-[11px] font-bold tracking-wider font-mono">LIVE SNAPSHOT</p>
          </div>
          <p className="text-[13px] text-[#191c1e] leading-snug">
            {s ? <>{s.criticalRisks} critical and {s.elevatedRisks} elevated stock-out risks; {s.nearExpiryBatches} batches expiring within 90 days ({f.moneyCompact(s.expiryValueAtRisk)} at risk).</> : summary.loading ? "Loading your inventory snapshot…" : "Snapshot unavailable."}
          </p>
          <div className="mt-2.5 pt-2 border-t border-[#90efef]/40 flex items-center justify-between">
            <span className="text-[10px] text-[#006e6e] font-medium">From your database, refreshed on open</span>
            <button onClick={() => send("Summarise the biggest inventory risks right now and what I should do first")} className="text-[11px] text-[#006e6e] font-bold hover:underline">Analyze →</button>
          </div>
        </div>

        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.sender === "user" ? "items-end" : "items-start"}`}>
            <div className={`max-w-[92%] p-3 rounded-xl text-[13px] leading-relaxed shadow-xs ${m.sender === "user" ? "bg-[#000a1e] text-white rounded-br-xs" : "bg-white text-[#191c1e] border border-[#e0e3e6] rounded-bl-xs"}`}>
              <p className="whitespace-pre-wrap">{m.text}</p>
              {m.sender === "ai" && m.meta && (
                <div className="mt-2 space-y-2 text-[12px]">
                  {m.meta.figures && m.meta.figures.length > 0 && (
                    <dl className="grid grid-cols-2 gap-x-2 gap-y-1 bg-[#f7f9fc] border border-[#eceef1] rounded-lg p-2">
                      {m.meta.figures.map((fig) => (<React.Fragment key={fig.label}><dt className="text-[#74777f]">{fig.label}</dt><dd className="font-mono font-bold text-right text-[#000a1e]">{fig.value}</dd></React.Fragment>))}
                    </dl>
                  )}
                  {m.meta.explanation && <p className="text-[#44474e]">{m.meta.explanation}</p>}
                  {m.meta.dataPeriod && <p className="text-[10px] text-[#74777f]">Data period: {m.meta.dataPeriod}</p>}
                  {m.meta.recommendations && m.meta.recommendations.length > 0 && (
                    <div><p className="font-bold text-[#000a1e]">Suggestions (not actions taken)</p><ul className="list-disc pl-4 text-[#44474e]">{m.meta.recommendations.map((r) => <li key={r}>{r}</li>)}</ul></div>
                  )}
                  {m.meta.limitations && m.meta.limitations.length > 0 && (
                    <div className="bg-[#fff8e6] border border-[#f0d9a0] rounded-lg p-2 text-[#6b4e00]"><p className="font-bold">Limitations</p><ul className="list-disc pl-4">{m.meta.limitations.map((l) => <li key={l}>{l}</li>)}</ul></div>
                  )}
                  {m.meta.references && m.meta.references.length > 0 && (
                    <p className="text-[10px] text-[#74777f]">Based on: {m.meta.references.slice(0, 6).map((r) => `${r.id}`).join(", ")}{m.meta.references.length > 6 ? ` +${m.meta.references.length - 6} more` : ""}</p>
                  )}
                  {m.meta.suggestedActions && m.meta.suggestedActions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {m.meta.suggestedActions.map((a) => (
                        <button key={a.type} onClick={() => onTriggerAction?.(a.type)} className="text-[11px] bg-[#f2f4f7] hover:bg-[#000a1e] hover:text-white text-[#000a1e] border border-[#c4c6cf] px-2 py-1 rounded-full font-semibold transition-colors">{a.label}</button>
                      ))}
                    </div>
                  )}
                  <p className="text-[10px] text-[#74777f]">{m.meta.source === "gemini" ? "AI-generated from your data. Verify before acting." : "Computed from the database (no language model)."}</p>
                </div>
              )}
            </div>
            {m.timestamp && <span className="text-[10px] text-[#74777f] mt-1 px-1">{m.timestamp}</span>}
          </div>
        ))}

        {loading && (
          <div role="status" className="flex items-center gap-2 p-3 bg-white rounded-xl border border-[#e0e3e6] text-[#006a6a] text-xs">
            <span className="material-symbols-outlined text-[18px] animate-spin">smart_toy</span>
            <span>Reading your inventory data…</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="px-3 pt-2 pb-1 bg-[#ffffff] border-t border-[#eceef1] flex flex-wrap gap-1.5">
        {quickPrompts.slice(0, 2).map((prompt) => (
          <button key={prompt} onClick={() => send(prompt)} disabled={loading} className="text-[11px] bg-[#f2f4f7] hover:bg-[#e0e3e6] disabled:opacity-60 text-[#191c1e] px-2.5 py-1 rounded-full border border-[#c4c6cf] transition-all text-left truncate max-w-full">{prompt}</button>
        ))}
      </div>

      <div className="p-3 border-t border-[#c4c6cf] bg-white">
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="relative flex items-center">
          <input
            id="copilot-query-input"
            aria-label="Ask the Copilot"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            disabled={loading}
            maxLength={1000}
            className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-[#74777f] bg-[#f7f9fc] text-[13px] text-[#191c1e] placeholder:text-[#74777f] focus:outline-none focus:ring-2 focus:ring-[#000a1e]/20 focus:border-[#000a1e] transition-all shadow-xs"
            placeholder="Ask about your inventory…"
            type="text"
          />
          <button type="submit" disabled={!inputVal.trim() || loading} aria-label="Send" className="absolute right-2 text-[#000a1e] hover:text-[#006a6a] disabled:text-[#c4c6cf] transition-colors p-1 flex items-center justify-center" title="Send query">
            <span className="material-symbols-outlined text-[20px]">send</span>
          </button>
        </form>
      </div>
    </aside>
  );
};
