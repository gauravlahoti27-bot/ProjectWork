import React, { useState } from "react";
import { useQuery } from "../../hooks/useQuery";
import { api } from "../../services/api";
import type { SupplierItem } from "../../types";
import { fieldCls, ghostBtn, ModalShell, primaryBtn, Spin } from "./ModalShell";

interface Props { isOpen: boolean; onClose: () => void; onSaved: (message: string) => void }

export const NewAssessmentModal: React.FC<Props> = ({ isOpen, onClose, onSaved }) => {
  const suppliers = useQuery(() => api.get<SupplierItem[]>("/suppliers"), [], isOpen);
  const [supplierId, setSupplierId] = useState("");
  const [reliabilityScore, setReliability] = useState(90);
  const [complianceScore, setCompliance] = useState(95);
  const [grade, setGrade] = useState<"A+" | "A" | "B" | "C">("A");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!isOpen) return null;
  const list = suppliers.data ?? [];
  const chosen = supplierId || list[0]?.id || "";
  const clamp = (v: number) => Math.min(100, Math.max(0, Math.round(v) || 0));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api.post(`/suppliers/${chosen}/assessments`, { reliabilityScore, complianceScore, grade, notes: notes || undefined });
      onSaved(`Assessment recorded for ${list.find((s) => s.id === chosen)?.name} (compliance ${complianceScore}%, grade ${grade}).`);
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save the assessment"); } finally { setBusy(false); }
  };

  return (
    <ModalShell id="assessment-modal" title="New Supplier Assessment" icon="add_chart" onClose={onClose} subtitle="A manual review by a person. Calculated delivery metrics are never overwritten."
      footer={<><button type="button" onClick={onClose} className={ghostBtn}>Cancel</button><button form="assessment-form" type="submit" disabled={busy || !chosen} className={primaryBtn}>{busy ? <Spin /> : null}<span>Record Assessment</span></button></>}>
      <form id="assessment-form" onSubmit={submit} className="space-y-4">
        {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg font-medium">{error}</div>}
        <div>
          <label htmlFor="as-supplier" className="text-xs font-semibold text-[#44474e] block mb-1">Supplier</label>
          <select id="as-supplier" value={chosen} onChange={(e) => setSupplierId(e.target.value)} className={fieldCls}>
            {suppliers.loading && <option>Loading…</option>}
            {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div><label htmlFor="as-rel" className="text-xs font-semibold text-[#44474e] block mb-1">Reliability (0-100)</label><input id="as-rel" type="number" min={0} max={100} value={reliabilityScore} onChange={(e) => setReliability(clamp(Number(e.target.value)))} className={fieldCls} /></div>
          <div><label htmlFor="as-comp" className="text-xs font-semibold text-[#44474e] block mb-1">Compliance (0-100)</label><input id="as-comp" type="number" min={0} max={100} value={complianceScore} onChange={(e) => setCompliance(clamp(Number(e.target.value)))} className={fieldCls} /></div>
          <div><label htmlFor="as-grade" className="text-xs font-semibold text-[#44474e] block mb-1">Grade</label><select id="as-grade" value={grade} onChange={(e) => setGrade(e.target.value as typeof grade)} className={fieldCls}>{["A+", "A", "B", "C"].map((g) => <option key={g}>{g}</option>)}</select></div>
        </div>
        <div><label htmlFor="as-notes" className="text-xs font-semibold text-[#44474e] block mb-1">Notes (optional)</label><textarea id="as-notes" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} className={fieldCls} placeholder="Audit findings, document checks, corrective actions…" /></div>
      </form>
    </ModalShell>
  );
};
