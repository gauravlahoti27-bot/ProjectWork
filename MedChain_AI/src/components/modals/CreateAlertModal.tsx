import React, { useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useQuery } from "../../hooks/useQuery";
import { api } from "../../services/api";
import { fieldCls, ghostBtn, ModalShell, primaryBtn, Spin } from "./ModalShell";

interface Props { isOpen: boolean; onClose: () => void; onSaved: (message: string) => void }

export const CreateAlertModal: React.FC<Props> = ({ isOpen, onClose, onSaved }) => {
  const { user } = useAuth();
  const products = useQuery(() => api.get<{ items: { id: string; name: string; sku: string }[] }>("/products?limit=200"), [], isOpen);
  const [productId, setProductId] = useState("");
  const [thresholdText, setThresholdText] = useState("7"); // raw text so the field can be cleared while typing
  const thresholdDays = Math.min(365, Math.max(1, Math.floor(Number(thresholdText)) || 0));
  const thresholdValid = Number.isInteger(Number(thresholdText)) && Number(thresholdText) >= 1 && Number(thresholdText) <= 365;
  const [facilityId, setFacilityId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!isOpen) return null;
  const list = products.data?.items ?? [];
  const chosen = productId || list[0]?.id || "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api.post("/alerts", { productId: chosen, facilityId: facilityId || null, thresholdDays });
      onSaved(`Alert rule saved for ${list.find((p) => p.id === chosen)?.name} (notify at ${thresholdDays} days of cover or less).`);
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save the rule"); } finally { setBusy(false); }
  };

  return (
    <ModalShell id="create-alert-modal" title="Configure Stock-Out Alert Rule" icon="notifications_active" onClose={onClose} subtitle="Get an in-app notification when days of stock cover fall to a threshold."
      footer={<><button type="button" onClick={onClose} className={ghostBtn}>Cancel</button><button form="alert-form" type="submit" disabled={busy || !chosen || !thresholdValid} className={primaryBtn}>{busy ? <Spin /> : null}<span>Save Alert Rule</span></button></>}>
      <form id="alert-form" onSubmit={submit} className="space-y-4">
        {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg font-medium">{error}</div>}
        <div>
          <label htmlFor="al-product" className="text-xs font-semibold text-[#44474e] block mb-1">Medicine</label>
          <select id="al-product" value={chosen} onChange={(e) => setProductId(e.target.value)} className={fieldCls}>
            {products.loading && <option>Loading…</option>}
            {list.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="al-days" className="text-xs font-semibold text-[#44474e] block mb-1">Trigger threshold (days of cover remaining)</label>
          <input id="al-days" type="number" min={1} max={365} value={thresholdText} onChange={(e) => setThresholdText(e.target.value)} className={fieldCls} required aria-invalid={!thresholdValid} />
          {!thresholdValid && <span className="text-[10px] text-[#ba1a1a] mt-1 block">Enter a whole number of days between 1 and 365.</span>}
        </div>
        <div>
          <label htmlFor="al-fac" className="text-xs font-semibold text-[#44474e] block mb-1">Facility scope</label>
          <select id="al-fac" value={facilityId} onChange={(e) => setFacilityId(e.target.value)} className={fieldCls}>
            <option value="">All my facilities</option>
            {user?.facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </div>
        <p className="text-[11px] text-[#74777f] leading-snug">The rule is checked whenever the stock analysis runs (every 30 minutes and on demand). Alerts appear under the bell icon, at most once a week per product and facility. SMS, pager and automatic ordering are not available; orders are always created by a person.</p>
      </form>
    </ModalShell>
  );
};
