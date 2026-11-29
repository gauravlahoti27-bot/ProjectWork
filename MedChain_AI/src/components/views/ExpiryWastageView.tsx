import React, { useMemo, useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useFormat } from "../../hooks/useFormat";
import { useQuery } from "../../hooks/useQuery";
import { api, qs } from "../../services/api";
import type { BatchRow, ExpiryList } from "../../types";
import { fieldCls, ghostBtn, ModalShell, primaryBtn, Row, Spin } from "../modals/ModalShell";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "../shared/Feedback";

interface ExpiryWastageViewProps {
  onOpenRedistributeModal: (batch: BatchRow) => void;
  onNotify: (message: string) => void;
  refreshKey: number;
  onChanged: () => void;
}

interface Geo { id: string; name: string; latitude: number | null; longitude: number | null }
const RANGES = [15, 30, 60, 90];

const WastageDialog: React.FC<{ batch: BatchRow; onClose: () => void; onDone: (m: string) => void }> = ({ batch, onClose, onDone }) => {
  const f = useFormat();
  const [qty, setQty] = useState(batch.quantity);
  const [reason, setReason] = useState(batch.daysToExpiry <= 0 ? "Expired stock disposal" : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ value: number }>("/inventory/wastage", { batchId: batch.id, quantity: qty, reason });
      onDone(`${qty} ${batch.unit} of ${batch.name} (batch ${batch.batchNumber}) written off: ${f.money(r.value)}.`);
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); }
  };
  return (
    <ModalShell title="Record Wastage / Disposal" icon="delete_sweep" onClose={onClose} subtitle={<>{batch.name} • Batch {batch.batchNumber} • {batch.facility}</>}
      footer={<><button onClick={onClose} className={ghostBtn}>Cancel</button><button onClick={submit} disabled={busy || qty <= 0 || qty > batch.quantity || reason.trim().length < 3} className={primaryBtn}>{busy ? <Spin /> : null}<span>Write Off Stock</span></button></>}>
      {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg font-medium">{error}</div>}
      <div className="p-4 bg-[#f7f9fc] rounded-xl border border-[#eceef1] space-y-3">
        <Row label="In this batch">{f.num(batch.quantity)} {batch.unit}</Row>
        <Row label="Expiry date">{f.date(batch.expiryDate)}</Row>
        <Row label="Value of write-off" last>{f.money(qty * batch.unitCost)}</Row>
      </div>
      <div><label htmlFor="w-qty" className="text-xs font-semibold text-[#44474e] block mb-1">Quantity to write off</label><input id="w-qty" type="number" min={1} max={batch.quantity} value={qty || ""} onChange={(e) => setQty(Math.floor(Number(e.target.value)))} className={fieldCls} /></div>
      <div><label htmlFor="w-reason" className="text-xs font-semibold text-[#44474e] block mb-1">Reason (required, kept in the audit trail)</label><input id="w-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} className={fieldCls} /></div>
      <p className="text-[11px] text-[#74777f]">This permanently reduces stock and is recorded as a wastage transaction against this batch.</p>
    </ModalShell>
  );
};

export const ExpiryWastageView: React.FC<ExpiryWastageViewProps> = ({ onOpenRedistributeModal, onNotify, refreshKey, onChanged }) => {
  const { facilityId, can } = useAuth();
  const f = useFormat();
  const [days, setDays] = useState(30);
  const [searchQuery, setSearchQuery] = useState("");
  const [writeOff, setWriteOff] = useState<BatchRow | null>(null);

  const data = useQuery(() => api.get<ExpiryList>(`/expiry/batches${qs({ facilityId, withinDays: days, includeExpired: true })}`), [facilityId, days, refreshKey]);
  const geo = useQuery(() => api.get<Geo[]>("/facilities"), []);
  const rows = (data.data?.rows ?? []).filter((b) => b.name.toLowerCase().includes(searchQuery.toLowerCase()) || b.batchNumber.toLowerCase().includes(searchQuery.toLowerCase()) || b.facility.toLowerCase().includes(searchQuery.toLowerCase()) || b.sku.toLowerCase().includes(searchQuery.toLowerCase()));
  const summary = data.data?.summary;
  const riskyFacilities = new Set((data.data?.rows ?? []).filter((b) => b.valueAtRisk > 0).map((b) => b.facilityId));
  const topBatch = useMemo(() => [...(data.data?.rows ?? [])].filter((b) => b.canRedistribute).sort((a, b) => b.valueAtRisk - a.valueAtRisk)[0], [data.data]);

  const placed = useMemo(() => {
    const withGeo = (geo.data ?? []).filter((x) => x.latitude !== null && x.longitude !== null);
    if (!withGeo.length) return [];
    const lats = withGeo.map((x) => x.latitude!), lons = withGeo.map((x) => x.longitude!);
    const [a, b, c, d] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
    const byFacility = new Map<string, number>();
    for (const r of data.data?.rows ?? []) byFacility.set(r.facilityId, (byFacility.get(r.facilityId) ?? 0) + r.valueAtRisk);
    return withGeo.map((x) => ({ ...x, x: 8 + (d === c ? 42 : ((x.longitude! - c) / (d - c)) * 84), y: 12 + (b === a ? 30 : (1 - (x.latitude! - a) / (b - a)) * 64), risk: byFacility.get(x.id) ?? 0 }));
  }, [geo.data, data.data]);
  const maxRisk = Math.max(1, ...placed.map((p) => p.risk));

  return (
    <div id="expiry-wastage-view" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#c4c6cf] pb-4">
        <div>
          <h1 className="font-serif-title font-bold text-[28px] text-[#000a1e] tracking-tight">Expiry &amp; Wastage Prediction</h1>
          <p className="text-[14px] text-[#44474e] mt-0.5">FEFO (First-Expired, First-Out) batch tracking, shelf-life monitoring, wastage records and redistribution planning.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <select aria-label="Expiry window" value={days} onChange={(e) => setDays(Number(e.target.value))} className="appearance-none bg-white border border-[#74777f] rounded-lg px-3.5 py-2 pr-9 text-xs font-semibold text-[#191c1e] shadow-xs cursor-pointer focus:outline-none">
              {RANGES.map((r) => <option key={r} value={r}>Next {r} Days</option>)}
            </select>
            <span className="material-symbols-outlined absolute right-2.5 top-1/2 -translate-y-1/2 text-[18px] text-[#74777f] pointer-events-none">date_range</span>
          </div>
          {can("inventory:transfer") && (
            <button id="optimize-all-expiry-btn" disabled={!topBatch} onClick={() => topBatch && onOpenRedistributeModal(topBatch)} title="Opens the redistribution plan for the batch with the most value at risk"
              className="flex items-center gap-1.5 bg-[#000a1e] hover:bg-[#002147] disabled:opacity-50 text-white px-4 py-2 rounded-lg text-xs font-bold transition-all shadow-sm active:scale-95">
              <span className="material-symbols-outlined text-[16px]">sync_alt</span><span>Plan Top Batch</span>
            </button>
          )}
        </div>
      </div>

      {data.loading && !data.data ? <LoadingBlock label="Loading batches…" /> : data.error ? <ErrorBlock message={data.error} onRetry={data.reload} /> : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white rounded-xl border border-[#c4c6cf] p-5 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="font-serif-title font-bold text-[17px] text-[#000a1e]">Facility Risk Map</h2>
                  <span className="text-xs text-[#74777f]">Value at risk of expiring unused, by facility (circle size).</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#ba1a1a]"></span> At risk</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-[#006e6e]"></span> None</span>
                </div>
              </div>
              <div className="relative h-40 w-full bg-[#f7f9fc] rounded-lg border border-[#eceef1] overflow-hidden">
                {placed.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-[11px] text-[#74777f]">No facility coordinates on record</div>}
                {placed.map((p) => {
                  const size = p.risk > 0 ? 14 + (p.risk / maxRisk) * 22 : 10;
                  return (
                    <div key={p.id} className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center" style={{ left: `${p.x}%`, top: `${p.y}%` }} title={`${p.name}: ${f.money(p.risk)} at risk`}>
                      <div className={`rounded-full ${p.risk > 0 ? "bg-[#ba1a1a]/70" : "bg-[#006e6e]"}`} style={{ width: size, height: size }}></div>
                      <span className="text-[9px] font-bold text-[#000a1e] mt-0.5 whitespace-nowrap">{p.name}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-1 gap-4">
              <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex items-center justify-between">
                <div>
                  <span className="text-[12px] font-medium text-[#74777f]">Inventory at Risk (next 90 days)</span>
                  <div className="text-[28px] font-bold text-[#ba1a1a] mt-1 font-serif-title">{f.moneyCompact(summary?.valueAtRisk)}</div>
                  <div className="text-[11px] text-[#44474e] mt-0.5 font-medium">{summary?.batchesNearExpiry ?? 0} batches across {riskyFacilities.size} facilit{riskyFacilities.size === 1 ? "y" : "ies"} · estimate after expected use</div>
                </div>
                <div className="w-12 h-12 rounded-xl bg-[#ffdad6] flex items-center justify-center text-[#ba1a1a]"><span className="material-symbols-outlined text-[26px]">hourglass_bottom</span></div>
              </div>
              <div className="bg-white p-5 rounded-xl border border-[#c4c6cf] shadow-xs flex items-center justify-between">
                <div>
                  <span className="text-[12px] font-medium text-[#74777f]">Expired Stock On Hand</span>
                  <div className="text-[28px] font-bold text-[#006e6e] mt-1 font-serif-title">{f.moneyCompact(summary?.expiredValue)}</div>
                  <div className="text-[11px] text-[#006e6e] font-semibold mt-0.5 flex items-center gap-1">
                    <span className="material-symbols-outlined text-[14px]">info</span><span>{summary?.expiredBatches ?? 0} expired batch(es) awaiting disposal · {summary?.slowMoving ?? 0} slow-moving</span>
                  </div>
                </div>
                <div className="w-12 h-12 rounded-xl bg-[#90efef]/30 flex items-center justify-center text-[#006e6e]"><span className="material-symbols-outlined text-[26px]">delete_forever</span></div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#c4c6cf] shadow-xs overflow-hidden">
            <div className="p-4 border-b border-[#c4c6cf] bg-[#f7f9fc] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-serif-title font-bold text-[17px] text-[#000a1e]">Batches Expiring Within {days} Days</h2>
                <span className="text-xs text-[#74777f]">Quantity at risk = batch quantity minus the demand expected before expiry, earliest-expiring batches first (FEFO). Expired batches are included.</span>
              </div>
              <div className="relative">
                <input type="text" placeholder="Search batch or SKU..." aria-label="Search batches" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#c4c6cf] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#000a1e] w-60" />
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px] text-[#74777f]">search</span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#f2f4f7] border-b border-[#c4c6cf] text-[#44474e] font-semibold uppercase tracking-wider">
                  <tr><th className="py-3 px-4">Medicine / SKU</th><th className="py-3 px-3">Batch No.</th><th className="py-3 px-3">Facility</th><th className="py-3 px-3">Days to Expiry</th><th className="py-3 px-3">Quantity</th><th className="py-3 px-3">At-Risk Value</th><th className="py-3 px-4 text-right">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-[#eceef1]">
                  {rows.length === 0 && <tr><td colSpan={7}><EmptyBlock icon="event_available" title="No batches expire in this window" /></td></tr>}
                  {rows.map((item) => (
                    <tr key={item.id} className="hover:bg-[#f7f9fc] transition-colors">
                      <td className="py-3.5 px-4"><div className="font-semibold text-[#191c1e] text-[13px]">{item.name}</div><div className="font-mono text-[10px] text-[#74777f]">{item.sku}{item.storage !== "Ambient" ? ` · ${item.storage}` : ""}</div></td>
                      <td className="py-3.5 px-3 font-mono text-[#74777f]">{item.batchNumber}</td>
                      <td className="py-3.5 px-3 text-[#44474e]">{item.facility}</td>
                      <td className="py-3.5 px-3">
                        <span className={`font-mono font-bold px-2 py-0.5 rounded-full text-[11px] ${item.daysToExpiry <= 14 ? "bg-[#ffdad6] text-[#93000a]" : item.daysToExpiry <= 25 ? "bg-[#aec7f6]/30 text-[#002147]" : "bg-[#90efef]/30 text-[#006e6e]"}`}>
                          {item.daysToExpiry <= 0 ? "Expired" : `${item.daysToExpiry} Days`}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[#191c1e]">{f.num(item.quantity)} <span className="text-[#74777f]">{item.unit}</span>{item.quantityAtRisk > 0 && <div className="text-[10px] text-[#ba1a1a]">{f.num(item.quantityAtRisk)} at risk</div>}</td>
                      <td className="py-3.5 px-3 font-mono font-bold text-[#ba1a1a]">{f.money(item.valueAtRisk)}</td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {item.canRedistribute && can("inventory:transfer") && <button onClick={() => onOpenRedistributeModal(item)} className="bg-[#000a1e] hover:bg-[#002147] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs active:scale-95">Redistribute</button>}
                        {can("inventory:wastage") && <button onClick={() => setWriteOff(item)} className={`${item.canRedistribute && can("inventory:transfer") ? "ml-2 " : ""}px-3 py-1.5 rounded-lg text-xs font-bold border border-[#c4c6cf] hover:bg-[#ffdad6] hover:text-[#93000a] transition-all`}>Write Off</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {writeOff && <WastageDialog batch={writeOff} onClose={() => setWriteOff(null)} onDone={(m) => { onNotify(m); onChanged(); }} />}
    </div>
  );
};
