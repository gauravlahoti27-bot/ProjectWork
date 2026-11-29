import React, { useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { api, qs } from "../../services/api";
import { fieldCls, ghostBtn, ModalShell, primaryBtn, Spin } from "./ModalShell";

export const REPORTS = [
  ["inventory-summary", "Inventory summary"], ["low-stock", "Low-stock report"], ["stock-out-risk", "Stock-out risk report"], ["expiry", "Expiry report"],
  ["wastage", "Wastage report"], ["procurement", "Procurement report"], ["supplier-performance", "Supplier performance report"], ["anomalies", "Anomaly report"],
] as const;

interface Props { reportType: string | null; isOpen: boolean; onClose: () => void; onDone: (message: string) => void }

export const ExportReportModal: React.FC<Props> = ({ reportType, isOpen, onClose, onDone }) => {
  const { facilityId, can } = useAuth();
  const [type, setType] = useState<string>(reportType ?? "inventory-summary");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  React.useEffect(() => { if (reportType) setType(reportType); }, [reportType, isOpen]);
  if (!isOpen) return null;
  const dated = type === "wastage" || type === "procurement";
  const label = REPORTS.find(([k]) => k === type)?.[1] ?? type;

  const download = async () => {
    setBusy(true); setError(null);
    try {
      await api.download(`/reports/${type}${qs({ facilityId, from: dated ? from : "", to: dated ? to : "", format: "csv" })}`, `medchain-${type}.csv`);
      onDone(`${label} downloaded as CSV.`);
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Download failed"); } finally { setBusy(false); }
  };

  return (
    <ModalShell id="export-modal" title="Export Report" icon="download" onClose={onClose} subtitle={<>Real data from the database, limited to facilities you can access</>}
      footer={<><button onClick={onClose} className={ghostBtn}>Cancel</button><button onClick={download} disabled={busy || !can("reports")} className={primaryBtn}>{busy ? <Spin /> : <span className="material-symbols-outlined text-[16px]">download</span>}<span>{busy ? "Preparing…" : "Download CSV"}</span></button></>}>
      {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg font-medium">{error}</div>}
      <div>
        <label htmlFor="rp-type" className="text-xs font-semibold text-[#44474e] block mb-1">Report</label>
        <select id="rp-type" value={type} onChange={(e) => setType(e.target.value)} className={fieldCls}>{REPORTS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      {dated && (
        <div className="grid grid-cols-2 gap-3">
          <div><label htmlFor="rp-from" className="text-xs font-semibold text-[#44474e] block mb-1">From (optional)</label><input id="rp-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={fieldCls} /></div>
          <div><label htmlFor="rp-to" className="text-xs font-semibold text-[#44474e] block mb-1">To (optional)</label><input id="rp-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} className={fieldCls} /></div>
        </div>
      )}
      <p className="text-[11px] text-[#74777f] leading-snug">Scope: {facilityId ? "the facility selected in the header" : "all facilities you can access"}. Format: CSV (opens in Excel or Google Sheets). PDF export is not available yet.</p>
    </ModalShell>
  );
};
