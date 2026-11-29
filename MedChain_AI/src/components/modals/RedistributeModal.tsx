import React, { useEffect, useState } from "react";
import { useFormat } from "../../hooks/useFormat";
import { useQuery } from "../../hooks/useQuery";
import { api } from "../../services/api";
import type { BatchRow, RedistPlan } from "../../types";
import { fieldCls, ghostBtn, ModalShell, primaryBtn, Spin } from "./ModalShell";
import { ErrorBlock, LoadingBlock } from "../shared/Feedback";

interface Props { batch: BatchRow | null; isOpen: boolean; onClose: () => void; onDone: (message: string) => void }

export const RedistributeModal: React.FC<Props> = ({ batch, isOpen, onClose, onDone }) => {
  const f = useFormat();
  const plan = useQuery(() => api.get<RedistPlan>(`/expiry/batches/${batch!.id}/targets`), [batch?.id], Boolean(isOpen && batch));
  const [alloc, setAlloc] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (plan.data) setAlloc(Object.fromEntries(plan.data.targets.map((t) => [t.facilityId, t.eligible ? t.recommendedTransfer : 0])));
    setError(null);
  }, [plan.data]);
  if (!isOpen || !batch) return null;

  const total = Object.values(alloc).reduce((s, n) => s + (n || 0), 0);
  const over = total > batch.quantity;
  const valueMoved = total * batch.unitCost;

  const execute = async () => {
    setBusy(true); setError(null);
    const done: string[] = [];
    try {
      for (const t of plan.data!.targets) {
        const q = alloc[t.facilityId] || 0;
        if (q <= 0) continue;
        await api.post("/inventory/transfers", { batchId: batch.id, toFacilityId: t.facilityId, quantity: q, reason: "Near-expiry redistribution" });
        done.push(`${f.num(q)} to ${t.name}`);
      }
      onDone(`Transferred ${done.join(", ")} (batch ${batch.batchNumber}). Stock levels updated at both facilities.`);
      onClose();
    } catch (e) {
      setError(`${e instanceof Error ? e.message : "Transfer failed"}${done.length ? ` Already completed: ${done.join(", ")}. Reopen this dialog for the updated plan.` : ""}`);
    } finally { setBusy(false); }
  };

  return (
    <ModalShell id="redistribute-modal-content" title="Redistribution Plan" icon="sync_alt" onClose={onClose} maxWidth="max-w-3xl"
      subtitle={<>{batch.name} • Batch {batch.batchNumber} • Origin: {batch.facility} • expires in {batch.daysToExpiry} days</>}
      footer={<><button onClick={onClose} className={ghostBtn}>Cancel</button>
        <button onClick={execute} disabled={busy || total <= 0 || over || !plan.data} className={primaryBtn}>{busy ? <><Spin /><span>Transferring…</span></> : <><span className="material-symbols-outlined text-[16px]">local_shipping</span><span>Confirm Transfers</span></>}</button></>}>
      {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg font-medium">{error}</div>}
      {plan.loading ? <LoadingBlock label="Matching facilities…" /> : plan.error ? <ErrorBlock message={plan.error} onRetry={plan.reload} /> : plan.data && (
        <>
          <div className="p-3 bg-[#aec7f6]/20 border border-[#aec7f6]/50 rounded-lg text-[#002147] flex gap-2 items-start">
            <span className="material-symbols-outlined text-[18px]">info</span>
            <div><b>Storage requirement: {plan.data.batch.storage}.</b> Facilities without the needed storage are disabled. Transfers keep the batch number and expiry date and take effect immediately. Check transport, handling and authorisation before confirming.</div>
          </div>
          <h3 className="font-serif-title font-bold text-[14px] text-[#000a1e]">Destination facilities (matched to expected demand gap)</h3>
          <table className="w-full text-left">
            <thead className="text-[#74777f]"><tr><th className="py-1">Facility</th><th>Distance (est.)</th><th>Demand gap</th><th className="text-right">Transfer units</th></tr></thead>
            <tbody className="divide-y divide-[#eceef1]">
              {plan.data.targets.map((t) => (
                <tr key={t.facilityId} className={t.eligible ? "" : "opacity-60"}>
                  <td className="py-2"><span className="font-semibold text-[#191c1e]">{t.name}</span><div className="text-[10px] text-[#74777f]">{t.eligible ? `${t.type} · uses ${f.num(t.dailyConsumption, 1)}/day, holds ${f.num(t.currentStock)}` : t.ineligibleReason}</div></td>
                  <td className="font-mono">{t.distanceKm === null ? "n/a" : `${t.distanceKm} km (~${t.travelMinutesEstimate} min)`}</td>
                  <td className="font-mono text-[#ba1a1a]">{t.deficitUnits > 0 ? `-${f.num(t.deficitUnits)}` : "none"}</td>
                  <td className="text-right"><input type="number" min={0} max={batch.quantity} disabled={!t.eligible} value={alloc[t.facilityId] ?? 0} aria-label={`Units to ${t.name}`} onChange={(e) => setAlloc({ ...alloc, [t.facilityId]: Math.max(0, Math.floor(Number(e.target.value)) || 0) })} className={`${fieldCls} w-24 text-right`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="grid grid-cols-2 gap-3 p-3 bg-[#f7f9fc] rounded-lg border border-[#eceef1]">
            <div><span className="text-[#74777f] block">Total units allocated</span><span className={`font-mono font-bold text-[15px] ${over ? "text-[#ba1a1a]" : "text-[#000a1e]"}`}>{f.num(total)} / {f.num(batch.quantity)}</span>{over && <span className="text-[10px] text-[#ba1a1a] block">More than is in the batch</span>}</div>
            <div><span className="text-[#74777f] block">Value of stock moved</span><span className="font-mono font-bold text-[15px] text-[#000a1e]">{f.money(valueMoved)}</span></div>
          </div>
        </>
      )}
    </ModalShell>
  );
};
