import React, { useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useFormat } from "../../hooks/useFormat";
import { api } from "../../services/api";
import type { Anomaly, AnomalyStatus } from "../../types";
import { timeAgo } from "../../utils/format";
import { fieldCls, ghostBtn, ModalShell, Spin } from "./ModalShell";

interface Props { anomaly: Anomaly | null; isOpen: boolean; onClose: () => void; onChanged: (message: string) => void }

export const InvestigateAnomalyModal: React.FC<Props> = ({ anomaly, isOpen, onClose, onChanged }) => {
  const { can } = useAuth();
  const f = useFormat();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<Anomaly | null>(null);
  React.useEffect(() => { setCurrent(anomaly); setNote(""); setError(null); }, [anomaly]);
  if (!isOpen || !current) return null;
  const a = current;
  const manage = can("anomaly:manage");

  const update = async (key: string, body: { status?: AnomalyStatus; note?: string }, message: string, close = false) => {
    setBusy(key); setError(null);
    try {
      const updated = await api.patch<Anomaly>(`/anomalies/${a.id}/status`, body);
      setCurrent(updated); setNote("");
      onChanged(message);
      if (close) onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Update failed"); } finally { setBusy(null); }
  };
  const btn = (key: string, label: string, onClick: () => void, primary = false, disabled = false) => (
    <button key={key} onClick={onClick} disabled={!!busy || disabled} className={`${primary ? "bg-[#000a1e] hover:bg-[#002147] text-white" : "bg-white border border-[#74777f] text-[#000a1e] hover:bg-[#f2f4f7]"} px-3.5 py-2 rounded-lg text-xs font-bold transition-all disabled:opacity-50 flex items-center gap-1.5`}>
      {busy === key && <Spin />}{label}
    </button>
  );

  return (
    <ModalShell id="investigate-modal" title="Anomaly Investigation" icon="troubleshoot" onClose={onClose} maxWidth="max-w-2xl"
      subtitle={<>{a.product.name} • {a.facility.name} • detected {timeAgo(a.detectedAt)} • status: {a.status.toLowerCase()}</>}
      footer={<><button onClick={onClose} className={ghostBtn}>Close</button>
        {manage && <div className="flex gap-2 flex-wrap justify-end">
          {a.status === "ACTIVE" && btn("inv", "Start investigating", () => update("inv", { status: "INVESTIGATING", note: note || undefined }, "Anomaly marked as under investigation."))}
          {a.status !== "RESOLVED" && a.status !== "REVIEWED" && btn("rev", "Mark reviewed", () => update("rev", { status: "REVIEWED", note: note || undefined }, "Anomaly marked as reviewed."))}
          {a.status !== "RESOLVED" && btn("res", "Resolve", () => update("res", { status: "RESOLVED", note: note || undefined }, "Anomaly resolved.", true), true, !note.trim() && a.notes.length === 0)}
        </div>}</>}>
      {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg font-medium">{error}</div>}
      <div className="p-4 bg-[#ffdad6]/40 border border-[#ffdad6] rounded-xl space-y-1">
        <div className="flex items-center justify-between"><span className="font-mono font-bold text-[#ba1a1a] text-sm">{f.pct(a.deviationPct)} vs baseline</span><span className="text-[11px] font-bold text-[#93000a] uppercase">{a.severity.toLowerCase()} priority</span></div>
        <p className="text-[#191c1e]">{a.explanation}</p>
        <p className="text-[11px] text-[#74777f]">Method: {a.method}. Baseline {f.num(a.baseline, 1)} · observed {f.num(a.observed, 1)}.</p>
      </div>
      <div>
        <h3 className="font-serif-title font-bold text-[14px] text-[#000a1e] mb-1.5">Suggested investigation steps</h3>
        <ul className="list-disc pl-5 text-[#44474e] space-y-1">{a.suggestedSteps.map((s) => <li key={s}>{s}</li>)}</ul>
        <p className="text-[11px] text-[#74777f] mt-2">An anomaly is a statistical indicator that deserves a look. It is not evidence of error, theft or misconduct by any person, supplier or facility.</p>
      </div>
      {a.notes.length > 0 && (
        <div>
          <h3 className="font-serif-title font-bold text-[14px] text-[#000a1e] mb-1.5">Investigation notes</h3>
          <ul className="space-y-1.5">{a.notes.map((n) => <li key={n.id} className="p-2 bg-[#f7f9fc] border border-[#eceef1] rounded-lg"><span className="text-[10px] text-[#74777f]">{timeAgo(n.createdAt)}</span><div className="text-[#191c1e]">{n.text}</div></li>)}</ul>
        </div>
      )}
      {manage && a.status !== "RESOLVED" && (
        <div>
          <label htmlFor="inv-note" className="text-xs font-semibold text-[#44474e] block mb-1">Add investigation note (required before resolving)</label>
          <textarea id="inv-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className={fieldCls} placeholder="What did you check, and what did you find?" />
          <div className="mt-2">{btn("note", "Save note", () => update("note", { note }, "Note added."), false, !note.trim())}</div>
        </div>
      )}
    </ModalShell>
  );
};
