import React, { useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { useFormat } from "../../hooks/useFormat";
import { useQuery } from "../../hooks/useQuery";
import { api } from "../../services/api";
import type { PoDraft, PurchaseOrder, SupplierItem } from "../../types";
import { fieldCls, ghostBtn, ModalShell, primaryBtn, Row, Spin } from "./ModalShell";

interface Props {
  draft?: PoDraft | null;
  order?: PurchaseOrder | null;
  onClose: () => void;
  onDone: (message: string) => void;
}

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft", PENDING_APPROVAL: "Pending approval", APPROVED: "Approved", PARTIALLY_RECEIVED: "Partially received", COMPLETED: "Completed", CANCELLED: "Cancelled", REJECTED: "Rejected",
};

/** One dialog for the whole purchase-order lifecycle. Every button calls the server, which re-checks permissions. */
export const PurchaseOrderDialog: React.FC<Props> = ({ draft, order, onClose, onDone }) => {
  const { can, user } = useAuth();
  const f = useFormat();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState(draft?.quantity ?? 0);
  const [supplierId, setSupplierId] = useState(draft?.suppliers[0]?.id ?? "");
  const [expected, setExpected] = useState("");
  const [notes, setNotes] = useState("");
  const [comment, setComment] = useState("");
  const [receiving, setReceiving] = useState(false);
  const [lines, setLines] = useState<Record<string, { quantity: number; batchNumber: string; expiryDate: string }>>({});

  const allSuppliers = useQuery(() => api.get<SupplierItem[]>("/suppliers"), [], Boolean(draft) && (draft?.suppliers.length ?? 0) === 0 && can("suppliers:read"));
  const supplierOptions = draft?.suppliers.length ? draft.suppliers.map((s) => ({ id: s.id, name: s.name, metrics: s.metrics })) : (allSuppliers.data ?? []).map((s) => ({ id: s.id, name: s.name, metrics: s.metrics }));
  const chosen = supplierOptions.find((s) => s.id === (supplierId || supplierOptions[0]?.id));

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key); setError(null);
    try { const msg = await fn(); onDone(msg); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "Request failed"); } finally { setBusy(null); }
  };

  // ------------------------------------------------------------ create mode
  if (draft) {
    const total = qty * draft.unitCost;
    const create = async (submit: boolean) => {
      const sid = supplierId || supplierOptions[0]?.id;
      if (!sid) throw new Error("Choose a supplier first");
      const po = await api.post<PurchaseOrder>("/purchase-orders", { facilityId: draft.facilityId, supplierId: sid, source: draft.source, notes: notes || undefined, expectedDate: expected || undefined, items: [{ productId: draft.productId, quantity: qty }] });
      if (submit) { await api.patch(`/purchase-orders/${po.id}/status`, { action: "submit" }); return `${po.number} created and submitted for approval.`; }
      return `${po.number} saved as a draft.`;
    };
    return (
      <ModalShell id="po-modal" title="Create Purchase Order" icon="receipt_long" onClose={onClose}
        subtitle={<>{draft.facility} • Draft: nothing is sent to the supplier until it is approved</>}
        footer={<>
          <button onClick={onClose} className={ghostBtn}>Cancel</button>
          <div className="flex gap-2">
            <button disabled={!!busy || qty <= 0 || !chosen} onClick={() => run("draft", () => create(false))} className="px-4 py-2.5 rounded-xl text-xs font-bold border border-[#74777f] bg-white hover:bg-[#f2f4f7] disabled:opacity-50">
              {busy === "draft" ? "Saving…" : "Save as Draft"}
            </button>
            <button disabled={!!busy || qty <= 0 || !chosen} onClick={() => run("submit", () => create(true))} className={primaryBtn}>
              {busy === "submit" ? <><Spin /><span>Submitting…</span></> : <><span className="material-symbols-outlined text-[16px]">send</span><span>Submit for Approval</span></>}
            </button>
          </div>
        </>}>
        {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg font-medium">{error}</div>}
        <div className="p-4 bg-[#f7f9fc] rounded-xl border border-[#eceef1] space-y-3">
          <Row label="Item Name">{draft.name}</Row>
          <Row label="SKU Identifier"><span className="font-mono">{draft.sku}</span></Row>
          <Row label="Unit cost (reference)">{f.money(draft.unitCost, 2)}</Row>
          <Row label="Estimated Total Cost" last><span className="font-mono text-[15px]">{f.money(total, 2)}</span></Row>
        </div>
        {draft.reasoning && <p className="text-[11px] text-[#44474e] leading-snug bg-[#90efef]/20 border border-[#90efef]/50 rounded-lg p-2.5"><b>How this quantity was calculated:</b> {draft.reasoning}</p>}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="po-qty" className="text-xs font-semibold text-[#44474e] block mb-1">Quantity ({draft.unit})</label>
            <input id="po-qty" type="number" min={1} value={qty || ""} onChange={(e) => setQty(Math.max(0, Math.floor(Number(e.target.value))))} className={fieldCls} />
          </div>
          <div>
            <label htmlFor="po-expected" className="text-xs font-semibold text-[#44474e] block mb-1">Expected delivery (optional)</label>
            <input id="po-expected" type="date" value={expected} onChange={(e) => setExpected(e.target.value)} className={fieldCls} />
          </div>
        </div>
        <div>
          <label htmlFor="po-supplier" className="text-xs font-semibold text-[#44474e] block mb-1">Supplier</label>
          <select id="po-supplier" value={supplierId || supplierOptions[0]?.id || ""} onChange={(e) => setSupplierId(e.target.value)} className={fieldCls}>
            {supplierOptions.length === 0 && <option value="">No supplier available</option>}
            {supplierOptions.map((s) => <option key={s.id} value={s.id}>{s.name}{s.metrics.reliability !== null ? ` — reliability ${s.metrics.reliability}` : " — no delivery history"}</option>)}
          </select>
          <span className="text-[10px] text-[#74777f] mt-1 block">
            {draft.suppliers.length ? "Ranked by calculated on-time and fulfilment rate for this product." : "No supplier has delivered this product before, so none is recommended. Choose one yourself."}
            {chosen?.metrics.onTimeRate != null && ` On-time ${chosen.metrics.onTimeRate}%, fulfilment ${chosen.metrics.fulfilmentRate}%, avg lead time ${chosen.metrics.avgLeadTimeDays} days.`}
          </span>
        </div>
        <div>
          <label htmlFor="po-notes" className="text-xs font-semibold text-[#44474e] block mb-1">Notes (optional)</label>
          <input id="po-notes" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} className={fieldCls} />
        </div>
      </ModalShell>
    );
  }

  // ------------------------------------------------------------ existing order mode
  if (!order) return null;
  const outstanding = order.items.filter((i) => i.quantity > i.receivedQty);
  const canApprove = can("procurement:approve");
  const canCreate = can("procurement:create");
  const canReceive = can("procurement:receive");
  const act = (action: "submit" | "approve" | "reject" | "cancel", msg: string) => run(action, async () => { await api.patch(`/purchase-orders/${order.id}/status`, { action, comment: comment || undefined }); return `${order.number} ${msg}.`; });
  const receive = () => run("receive", async () => {
    const items = outstanding.map((i) => ({ i, l: lines[i.id] })).filter((x) => x.l && x.l.quantity > 0).map(({ i, l }) => ({ poItemId: i.id, quantity: l.quantity, batchNumber: l.batchNumber.trim(), expiryDate: l.expiryDate }));
    if (!items.length) throw new Error("Enter a quantity, batch number and expiry date for at least one line");
    if (items.some((x) => !x.batchNumber || !x.expiryDate)) throw new Error("Each received line needs a batch number and an expiry date");
    await api.post(`/purchase-orders/${order.id}/receive`, { items });
    return `Goods received against ${order.number}. Inventory updated.`;
  });
  const setLine = (id: string, patch: Partial<{ quantity: number; batchNumber: string; expiryDate: string }>) =>
    setLines((l) => ({ ...l, [id]: { quantity: 0, batchNumber: "", expiryDate: "", ...l[id], ...patch } }));

  return (
    <ModalShell id="po-modal" title={`Purchase Order ${order.number}`} icon="receipt_long" onClose={onClose}
      subtitle={<>{order.supplier.name} • {order.facility.name} • {STATUS_LABEL[order.status]}</>}
      footer={<>
        <button onClick={onClose} className={ghostBtn}>Close</button>
        <div className="flex gap-2 flex-wrap justify-end">
          {order.status === "DRAFT" && canCreate && <button disabled={!!busy} onClick={() => act("submit", "submitted for approval")} className={primaryBtn}>{busy === "submit" ? <Spin /> : null}<span>Submit for Approval</span></button>}
          {order.status === "PENDING_APPROVAL" && canApprove && <>
            <button disabled={!!busy} onClick={() => act("reject", "rejected")} className="px-4 py-2.5 rounded-xl text-xs font-bold border border-[#ba1a1a] text-[#ba1a1a] hover:bg-[#ffdad6] disabled:opacity-50">Reject</button>
            <button disabled={!!busy} onClick={() => act("approve", "approved")} className={primaryBtn}>{busy === "approve" ? <Spin /> : <span className="material-symbols-outlined text-[16px]">check_circle</span>}<span>Approve</span></button>
          </>}
          {(order.status === "APPROVED" || order.status === "PARTIALLY_RECEIVED") && canReceive && (receiving
            ? <button disabled={!!busy} onClick={receive} className={primaryBtn}>{busy === "receive" ? <Spin /> : <span className="material-symbols-outlined text-[16px]">inventory</span>}<span>Confirm Receipt</span></button>
            : <button onClick={() => setReceiving(true)} className={primaryBtn}><span className="material-symbols-outlined text-[16px]">inventory</span><span>Receive Goods</span></button>)}
        </div>
      </>}>
      {error && <div role="alert" className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg font-medium">{error}</div>}
      <div className="p-4 bg-[#f7f9fc] rounded-xl border border-[#eceef1] space-y-3">
        <Row label="Status">{STATUS_LABEL[order.status]}</Row>
        <Row label="Created">{f.date(order.createdAt)}</Row>
        <Row label="Expected delivery">{f.date(order.expectedDate)}</Row>
        <Row label="Total cost" last><span className="font-mono text-[15px]">{f.money(order.totalCost, 2)}</span></Row>
      </div>
      {order.rejectionReason && <p className="p-2.5 bg-[#ffdad6] text-[#93000a] rounded-lg"><b>Rejected:</b> {order.rejectionReason}</p>}
      <table className="w-full text-left">
        <thead className="text-[#74777f]"><tr><th className="py-1">Item</th><th>Ordered</th><th>Received</th><th className="text-right">Unit cost</th></tr></thead>
        <tbody className="divide-y divide-[#eceef1]">
          {order.items.map((i) => (
            <tr key={i.id}><td className="py-2"><span className="font-semibold text-[#191c1e]">{i.name}</span><div className="font-mono text-[10px] text-[#74777f]">{i.sku}</div></td><td className="font-mono">{f.num(i.quantity)} {i.unit}</td><td className="font-mono">{f.num(i.receivedQty)}</td><td className="font-mono text-right">{f.money(i.unitCost, 2)}</td></tr>
          ))}
        </tbody>
      </table>
      {order.status === "PENDING_APPROVAL" && canApprove && (
        <div>
          <label htmlFor="po-comment" className="text-xs font-semibold text-[#44474e] block mb-1">Comment (required to reject)</label>
          <input id="po-comment" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} className={fieldCls} />
          {order.createdById === user?.id && user.role !== "SYSTEM_ADMIN" && <span className="text-[10px] text-[#ba1a1a] mt-1 block">You created this order. Another approver must approve it (separation of duties).</span>}
        </div>
      )}
      {receiving && (
        <div className="space-y-3 border-t border-[#eceef1] pt-3">
          <p className="font-semibold text-[#000a1e]">Record what actually arrived</p>
          {outstanding.map((i) => (
            <div key={i.id} className="grid grid-cols-3 gap-2 items-end">
              <div className="col-span-3 text-[#44474e]">{i.name} — {i.quantity - i.receivedQty} outstanding</div>
              <div><label className="text-[10px] text-[#74777f]">Quantity</label><input type="number" min={0} max={i.quantity - i.receivedQty} value={lines[i.id]?.quantity || ""} onChange={(e) => setLine(i.id, { quantity: Math.floor(Number(e.target.value)) })} className={fieldCls} aria-label={`Received quantity for ${i.name}`} /></div>
              <div><label className="text-[10px] text-[#74777f]">Batch number</label><input value={lines[i.id]?.batchNumber ?? ""} onChange={(e) => setLine(i.id, { batchNumber: e.target.value })} className={fieldCls} aria-label={`Batch number for ${i.name}`} /></div>
              <div><label className="text-[10px] text-[#74777f]">Expiry date</label><input type="date" value={lines[i.id]?.expiryDate ?? ""} onChange={(e) => setLine(i.id, { expiryDate: e.target.value })} className={fieldCls} aria-label={`Expiry date for ${i.name}`} /></div>
            </div>
          ))}
        </div>
      )}
      {(order.status === "DRAFT" || order.status === "PENDING_APPROVAL" || order.status === "APPROVED") && canCreate && !receiving && (
        <button disabled={!!busy} onClick={() => act("cancel", "cancelled")} className="text-[11px] font-semibold text-[#ba1a1a] hover:underline">Cancel this order</button>
      )}
    </ModalShell>
  );
};
